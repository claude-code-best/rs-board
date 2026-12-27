//! Only files listed in the compiled NSH Web package can be served.
//! The entry page goes through the session-aware HTML handler instead.
use axum::{body::Body, http::header, response::Response};
use std::ops::Range;

pub(super) const INDEX: &str = include_str!(concat!(env!("OUT_DIR"), "/index.html"));
static PACKAGE: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/nsh.bin"));

struct Asset {
    path: &'static str,
    mime: &'static str,
    gzip: bool,
    bytes: Range<usize>,
}

include!(concat!(env!("OUT_DIR"), "/nsh.rs"));

pub(super) fn asset(path: &str) -> Option<Response> {
    let file = FILES.iter().find(|file| file.path == path)?;
    let mut response = Response::builder().header(header::CONTENT_TYPE, file.mime);
    if file.gzip {
        response = response.header(header::CONTENT_ENCODING, "gzip");
    }
    Some(
        response
            .body(Body::from(&PACKAGE[file.bytes.clone()]))
            .unwrap(),
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn entry_references_embedded_modules_and_wasm() {
        let (_, rest) = INDEX.split_once("id=\"nsh-app\">").unwrap();
        let (config, _) = rest.split_once("</script>").unwrap();
        let app: serde_json::Value = serde_json::from_str(config).unwrap();
        for key in ["runtime", "code", "wasm", "host"] {
            let Some(path) = app[key].as_str() else {
                assert_eq!(key, "host");
                continue;
            };
            let path = path
                .strip_prefix("/_nsh/")
                .unwrap_or(path)
                .trim_start_matches("./");
            let response = asset(path).unwrap_or_else(|| panic!("missing {path}"));
            let headers = response.headers();
            if key == "wasm" {
                assert_eq!(headers[header::CONTENT_TYPE], "application/wasm");
                assert_eq!(headers[header::CONTENT_ENCODING], "gzip");
            } else {
                assert_eq!(
                    headers[header::CONTENT_TYPE],
                    "text/javascript; charset=utf-8"
                );
            }
        }
    }

    #[test]
    fn no_directory_index_or_filesystem_fallback() {
        for path in [
            "",
            "/",
            "index.html",
            "index.html.gz",
            "../Cargo.toml",
            "missing.js",
        ] {
            assert!(asset(path).is_none(), "{path}");
        }
        for file in FILES {
            let bytes = &PACKAGE[file.bytes.clone()];
            assert_eq!(file.gzip, bytes.starts_with(&[0x1f, 0x8b]), "{}", file.path);
        }
    }
}
