//! Same-origin Web entry for browser navigation. The no-script renderer
//! remains available for readers, disabled JavaScript and explicit opt-in.
use super::*;
use axum::{http::Uri, response::Html};

const POLICY: &str = "default-src 'none'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self'; font-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'";

pub(super) fn entry(s: &Session, uri: &Uri) -> Response {
    let base = render::esc(s.prefix());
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
    let fallback = render::esc(&fallback);
    let meta = format!(
        r#"<meta name="inspect-base" content="{base}">
<meta name="inspect-token" content="{}">
<noscript><meta http-equiv="refresh" content="0;url={fallback}"></noscript>"#,
        s.inspector.token
    );
    let html = assets::INDEX
        .replace(
            r#"<link rel="manifest" href="/_nsh/manifest.webmanifest">"#,
            "",
        )
        .replace("/_nsh/", &format!("{base}/_nsh/"))
        .replace("<head>", &format!("<head>\n{meta}"))
        .replace(r#"lang="en""#, r#"lang="zh-CN""#)
        .replace(", maximum-scale=1", "");
    ([("content-security-policy", POLICY)], Html(html)).into_response()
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
