//! Index the checked-in NSH package at compile time. Cargo never runs the
//! frontend toolchain or touches the network to build the inspector.
use std::{env, fmt::Write, fs, path::PathBuf};

fn main() {
    println!("cargo:rerun-if-changed=assets");
    let out = PathBuf::from(env::var_os("OUT_DIR").unwrap());
    let mut parts: Vec<_> = fs::read_dir("assets")
        .expect("missing NSH assets: run python3 scripts/build_inspector.py")
        .map(|file| file.unwrap().path())
        .filter(|path| path.extension().is_some_and(|ext| ext == "bin"))
        .collect();
    parts.sort();
    let mut package = Vec::new();
    for (i, path) in parts.iter().enumerate() {
        assert_eq!(
            path.file_name().unwrap().to_str().unwrap(),
            format!("nsh-{i:03}.bin")
        );
        package.extend(fs::read(path).unwrap());
    }

    let mut rest = package
        .strip_prefix(b"NSH1\n")
        .expect("invalid NSH package");
    let mut table = String::from("static FILES: &[Asset] = &[\n");
    let mut index = None;
    while !rest.is_empty() {
        let newline = rest.iter().position(|&byte| byte == b'\n').unwrap();
        let (name, size) = str::from_utf8(&rest[..newline])
            .unwrap()
            .split_once(' ')
            .unwrap();
        let start = package.len() - rest.len() + newline + 1;
        let (bytes, next) = rest[newline + 1..].split_at(size.parse().unwrap());
        rest = next;
        if name == "index.html" {
            assert!(index.replace(bytes).is_none());
            continue;
        }
        let path = name.strip_suffix(".gz").unwrap_or(name);
        let gzip = name != path;
        assert!(
            path.split('/')
                .all(|s| !s.is_empty() && !s.starts_with('.') && !s.contains('\\'))
        );
        let mime = match path.rsplit('.').next().unwrap() {
            "js" => "text/javascript; charset=utf-8",
            "css" => "text/css; charset=utf-8",
            "wasm" => "application/wasm",
            "bin" => "application/octet-stream",
            "webmanifest" => "application/manifest+json",
            "txt" => "text/plain; charset=utf-8",
            "png" => "image/png",
            "svg" => "image/svg+xml",
            "woff2" => "font/woff2",
            _ => panic!("unsupported NSH asset: {path}"),
        };
        let end = start + bytes.len();
        writeln!(
            table,
            "Asset {{ path: {path:?}, mime: {mime:?}, gzip: {gzip}, bytes: {start}..{end} }},"
        )
        .unwrap();
    }
    table.push_str("];\n");
    fs::write(
        out.join("index.html"),
        index.expect("missing NSH index.html"),
    )
    .unwrap();
    fs::write(out.join("nsh.bin"), package).unwrap();
    fs::write(out.join("nsh.rs"), table).unwrap();
}
