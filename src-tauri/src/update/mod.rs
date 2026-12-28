//! Updates in the shell: the service that looks for them ([`service`]) and
//! what it remembers between runs ([`file`]). The rules are those of
//! [`elepe_core::update`].

pub mod file;
pub mod service;
