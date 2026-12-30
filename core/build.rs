fn main() -> Result<(), Box<dyn std::error::Error>> {
    let mut config = tonic_prost_build::Config::new();
    config.protoc_executable(protoc_bin_vendored::protoc_bin_path()?);
    println!("cargo:rerun-if-changed=proto");
    tonic_prost_build::configure()
        .type_attribute(".starwing.panel", "#[derive(serde::Serialize)]")
        .compile_with_config(
            config,
            &["proto/game.proto", "proto/panel.proto"],
            &["proto"],
        )?;
    Ok(())
}
