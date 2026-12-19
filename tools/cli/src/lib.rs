use clap::{Parser, Subcommand};

mod release;
pub mod utils;
mod vscode;

#[derive(Parser)]
#[command(version)]
#[command(about = "MarkFlowy Development Tool")]
struct Cli {
    #[command(subcommand)]
    command: Option<Commands>,
}

#[derive(Subcommand)]
enum Commands {
    Release(release::Release),
    ReleaseVscode(vscode::ReleaseVscode),
}

pub fn run() -> anyhow::Result<()> {
    let cli = Cli::parse();

    match &cli.command {
        Some(Commands::Release(name)) => {
            release::main(name.major, name.minor, name.patch);
        }
        Some(Commands::ReleaseVscode(options)) => options.dispatch()?,
        None => {}
    }
    Ok(())
}
