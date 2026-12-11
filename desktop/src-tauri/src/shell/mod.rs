//! A generic desktop shell for a local web application: it supervises the application's own server process, shows
//! the page that server serves in the main window, and gives that page a snapshot of its own window. Nothing in
//! here names the application; `app.rs` supplies the configuration and the texts.

pub mod capture;
pub mod commands;
pub mod settings;
pub mod shell_env;
pub mod supervisor;
pub mod visibility;
