fn main() {
    if std::path::Path::new("../dist").exists() {
        tauri_build::build();
    }
}
