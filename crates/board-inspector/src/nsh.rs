//! Same-origin Web entry for browser navigation. The no-script renderer
//! remains available for readers, disabled JavaScript and explicit opt-in.
use super::*;
use axum::{http::Uri, response::Html};

const POLICY: &str = "default-src 'none'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self'; font-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'";

pub(super) fn entry(s: &Session, uri: &Uri) -> Response {
    let mut fallback = format!("{}{}", s.prefix(), uri.path());
    let mut query = url::form_urlencoded::Serializer::new(String::new());
    for (key, value) in url::form_urlencoded::parse(uri.query().unwrap_or("").as_bytes()) {
        if key != "ui" {
            query.append_pair(&key, &value);
        }
    }
    fallback.push('?');
    query.append_pair("ui", "classic");
    fallback.push_str(&query.finish());
    let meta = maud::html! {
        meta name="inspect-base" content=(s.prefix());
        meta name="inspect-token" content=(&s.inspector.token);
        noscript { meta http-equiv="refresh" content={ "0;url=" (fallback) }; }
    }
    .into_string();
    let html = mounted_index(s.prefix())
        .replace("<head>", &format!("<head>\n{meta}"))
        .replace(r#"lang="en""#, r#"lang="zh-CN""#)
        .replace(", maximum-scale=1", "");
    ([("content-security-policy", POLICY)], Html(html)).into_response()
}

// HTML attributes decode entities but the NSH loader parses the two JSON
// scripts as raw text. In particular, a mount such as /team&ops must keep
// its literal ampersand inside the app and prefetch configurations.
fn mounted_index(base: &str) -> String {
    let html_path = maud::html! { (base) "/_nsh/" }.into_string();
    let quoted = json!(format!("{base}/_nsh/"))
        .to_string()
        .replace('<', r"\u003c");
    let json_path = &quoted[1..quoted.len() - 1];
    let mut output = String::with_capacity(assets::INDEX.len());
    const JSON: &str = r#"<script type="application/json""#;
    // The standalone package's manifest assumes a root deployment. Remove
    // it before adding the host prefix, including for nested inspectors.
    let index = assets::INDEX.replace(
        r#"<link rel="manifest" href="/_nsh/manifest.webmanifest">"#,
        "",
    );
    for part in index.split_inclusive("</script>") {
        if let Some((before, script)) = part.split_once(JSON) {
            output.push_str(&before.replace("/_nsh/", &html_path));
            output.push_str(JSON);
            output.push_str(&script.replace("/_nsh/", json_path));
        } else {
            output.push_str(&part.replace("/_nsh/", &html_path));
        }
    }
    output
}

pub(super) fn preference(uri: &Uri) -> Option<bool> {
    url::form_urlencoded::parse(uri.query()?.as_bytes()).find_map(|(key, value)| {
        match (key.as_ref(), value.as_ref()) {
            ("ui", "classic") => Some(true),
            ("ui", "nsh") => Some(false),
            _ => None,
        }
    })
}
