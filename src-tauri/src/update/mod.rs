//! Updates in the shell: the service that looks for them ([`service`]), what
//! it remembers between runs ([`file`]), what is put away before an install
//! ([`install`]) and where updates come from in a release copy ([`plugin`]).
//! The rules are those of [`elepe_core::update`].

pub mod file;
pub mod install;
pub mod plugin;
pub mod service;
