#[cfg(feature = "pioneer")]
pub fn set_secret(account: &str, secret: &str) -> Result<(), String> {
    let entry = keyring::Entry::new("Joy", account).map_err(|error| error.to_string())?;
    entry
        .set_password(secret)
        .map_err(|error| error.to_string())
}

#[cfg(feature = "pioneer")]
pub fn get_secret(account: &str) -> Result<Option<String>, String> {
    let entry = keyring::Entry::new("Joy", account).map_err(|error| error.to_string())?;
    match entry.get_password() {
        Ok(secret) => Ok(Some(secret)),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(error) => Err(error.to_string()),
    }
}

#[cfg(not(feature = "pioneer"))]
pub fn set_secret(account: &str, secret: &str) -> Result<(), String> {
    let _ = (account, secret);
    Err("This build has no AI.".into())
}

#[cfg(not(feature = "pioneer"))]
pub fn get_secret(account: &str) -> Result<Option<String>, String> {
    let _ = account;
    Err("This build has no AI.".into())
}
