//! Encrypts a book before it leaves this device, so Google keeps files it cannot read.
//!
//! The book has one random key. It never leaves the device unsealed: `joy.lock.json` in the
//! Drive folder holds it twice, sealed once by the passphrase and once by a recovery code.
//! Every file is sealed with XChaCha20-Poly1305 under a fresh random nonce, and so is its name,
//! which also carries the SHA-256 of what is inside. Google still sees how many files there are,
//! how large they are, and when they change.

use std::collections::BTreeMap;

use argon2::{Algorithm, Argon2, Params, Version};
use base64::{
    Engine,
    engine::general_purpose::{STANDARD, URL_SAFE_NO_PAD},
};
use chacha20poly1305::{
    KeyInit, XChaCha20Poly1305, XNonce,
    aead::{Aead, Payload},
};
use serde::{Deserialize, Serialize};
use zeroize::Zeroizing;

use super::sync::{Listing, Remote, RemoteFile, sha};
use crate::error::{AppError, AppResult};

pub const LOCK: &str = "joy.lock.json";
pub const SHORTEST: usize = 12;
const NONCE: usize = 24;

/// What the passphrase costs to try. A thief with the file pays this for every guess.
#[cfg(not(test))]
const COST: Cost = Cost {
    memory: 64 * 1024,
    rounds: 3,
};
#[cfg(test)]
const COST: Cost = Cost {
    memory: 64,
    rounds: 1,
};
/// The file is read from Drive, so it may not ask this device for more than this.
const MOST: Cost = Cost {
    memory: 512 * 1024,
    rounds: 12,
};

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct Cost {
    /// In KiB.
    memory: u32,
    rounds: u32,
}

/// The book's own key, wiped from memory when it is dropped.
#[derive(Clone)]
pub struct Key(Zeroizing<[u8; 32]>);

impl Key {
    pub fn to_text(&self) -> Zeroizing<String> {
        Zeroizing::new(STANDARD.encode(self.0.as_slice()))
    }
    pub fn from_text(text: &str) -> AppResult<Self> {
        let bytes = Zeroizing::new(STANDARD.decode(text.trim()).unwrap_or_default());
        let array = <[u8; 32]>::try_from(bytes.as_slice()).map_err(|_| {
            AppError::new("The key kept on this device is damaged. Type the passphrase again.")
        })?;
        Ok(Self(Zeroizing::new(array)))
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct Sealed {
    salt: String,
    key: String,
}

/// `joy.lock.json`. Nothing in it is of use without the passphrase or the code.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LockFile {
    joy_lock: u32,
    pub id: String,
    cost: Cost,
    passphrase: Sealed,
    recovery: Sealed,
}

fn random<const N: usize>() -> AppResult<Zeroizing<[u8; N]>> {
    let mut bytes = Zeroizing::new([0; N]);
    getrandom::fill(bytes.as_mut_slice())
        .map_err(|_| AppError::new("This device could not make a random key. Try again."))?;
    Ok(bytes)
}

fn seal(key: &Key, about: &str, plain: &[u8]) -> AppResult<Vec<u8>> {
    let nonce = random::<NONCE>()?;
    let cipher = XChaCha20Poly1305::new(key.0.as_slice().into());
    let payload = Payload {
        msg: plain,
        aad: about.as_bytes(),
    };
    let sealed = cipher
        .encrypt(XNonce::from_slice(nonce.as_slice()), payload)
        .map_err(|_| AppError::new("That file could not be encrypted."))?;
    Ok([nonce.as_slice(), &sealed].concat())
}

/// None when the key is wrong or a single byte was changed.
fn unseal(key: &Key, about: &str, sealed: &[u8]) -> Option<Vec<u8>> {
    let (nonce, sealed) = sealed.split_at_checked(NONCE)?;
    let payload = Payload {
        msg: sealed,
        aad: about.as_bytes(),
    };
    XChaCha20Poly1305::new(key.0.as_slice().into())
        .decrypt(XNonce::from_slice(nonce), payload)
        .ok()
}

fn from_secret(secret: &str, salt: &[u8], cost: Cost) -> AppResult<Key> {
    let trouble = |_| AppError::new("The lock on this book could not be read.");
    if cost.memory > MOST.memory || cost.rounds > MOST.rounds {
        return Err(AppError::new("The lock on this book could not be read."));
    }
    let params = Params::new(cost.memory, cost.rounds, 1, Some(32)).map_err(trouble)?;
    let mut key = Zeroizing::new([0; 32]);
    Argon2::new(Algorithm::Argon2id, Version::V0x13, params)
        .hash_password_into(secret.as_bytes(), salt, key.as_mut_slice())
        .map_err(trouble)?;
    Ok(Key(key))
}

/// No I, L, O or U, so a code read from paper has one spelling.
const LETTERS: &[u8; 32] = b"0123456789ABCDEFGHJKMNPQRSTVWXYZ";

/// 160 random bits in eight groups of four.
fn new_code() -> AppResult<String> {
    let bytes = random::<32>()?;
    let letters: Vec<String> = bytes
        .chunks(4)
        .map(|group| {
            let letter = |byte: &u8| LETTERS[usize::from(byte % 32)] as char;
            group.iter().map(letter).collect()
        })
        .collect();
    Ok(letters.join("-"))
}

/// The code as Joy made it, from however it was typed. None when it cannot be one.
fn read_code(typed: &str) -> Option<String> {
    let mut code = String::new();
    for letter in typed.chars().filter(|c| !c.is_whitespace() && *c != '-') {
        let letter = match letter.to_ascii_uppercase() {
            'O' => '0',
            'I' | 'L' => '1',
            other => other,
        };
        if !letter.is_ascii() || !LETTERS.contains(&(letter as u8)) {
            return None;
        }
        code.push(letter);
    }
    (code.len() == 32).then_some(code)
}

impl LockFile {
    /// A lock for a book that has none. Gives back the recovery code, which is shown once.
    pub fn new(passphrase: &str) -> AppResult<(Self, Key, String)> {
        let key = Key(random::<32>()?);
        let id = uuid::Uuid::new_v4().simple().to_string();
        let (lock, code) = Self::around(&key, id, passphrase)?;
        Ok((lock, key, code))
    }

    /// The same key behind a new passphrase and a new code.
    pub fn around(key: &Key, id: String, passphrase: &str) -> AppResult<(Self, String)> {
        if passphrase.chars().count() < SHORTEST {
            return Err(AppError::new(format!(
                "Use at least {SHORTEST} characters. Four or five unrelated words are easy to remember and hard to guess."
            )));
        }
        let code = new_code()?;
        let wrap = |secret: &str, kind: &str| -> AppResult<Sealed> {
            let salt = random::<16>()?;
            let outer = from_secret(secret, salt.as_slice(), COST)?;
            let sealed = seal(&outer, &format!("joy lock 1 {kind} {id}"), key.0.as_slice())?;
            Ok(Sealed {
                salt: STANDARD.encode(salt.as_slice()),
                key: STANDARD.encode(sealed),
            })
        };
        let plain_code = code.replace('-', "");
        let lock = Self {
            joy_lock: 1,
            cost: COST,
            passphrase: wrap(passphrase, "passphrase")?,
            recovery: wrap(&plain_code, "recovery")?,
            id,
        };
        Ok((lock, code))
    }

    pub fn read(bytes: &[u8]) -> AppResult<Self> {
        let lock: Self = serde_json::from_slice(bytes)
            .map_err(|_| AppError::new("The lock on this book could not be read."))?;
        // The id becomes part of a file name on some systems.
        let plain = lock.id.len() == 32 && lock.id.chars().all(|c| c.is_ascii_hexdigit());
        if lock.joy_lock != 1 || !plain {
            return Err(AppError::new(
                "This book was encrypted by a newer Joy. Update Joy on this device.",
            ));
        }
        Ok(lock)
    }

    pub fn bytes(&self) -> AppResult<Vec<u8>> {
        Ok(serde_json::to_vec_pretty(self)?)
    }

    /// The book's key, from the passphrase or from the recovery code.
    pub fn open(&self, secret: &str) -> AppResult<Key> {
        let attempt = |sealed: &Sealed, secret: &str, kind: &str| -> AppResult<Option<Key>> {
            let salt = STANDARD.decode(&sealed.salt).unwrap_or_default();
            let outer = from_secret(secret, &salt, self.cost)?;
            let inside = STANDARD.decode(&sealed.key).unwrap_or_default();
            let about = format!("joy lock 1 {kind} {}", self.id);
            let key = unseal(&outer, &about, &inside).map(Zeroizing::new);
            Ok(key
                .and_then(|key| <[u8; 32]>::try_from(key.as_slice()).ok())
                .map(|key| Key(Zeroizing::new(key))))
        };
        if let Some(key) = attempt(&self.passphrase, secret, "passphrase")? {
            return Ok(key);
        }
        if let Some(code) = read_code(secret) {
            if let Some(key) = attempt(&self.recovery, &code, "recovery")? {
                return Ok(key);
            }
        }
        Err(AppError::new(
            "That is not the passphrase or the recovery code for this book.",
        ))
    }
}

/// A Drive folder whose files only this key can read. It looks like a plain one to the sync.
pub struct Locked<R> {
    pub inner: R,
    key: Key,
    id: String,
    /// What was listed: a file's id to its path in the book and to the sealed file in Drive.
    known: BTreeMap<String, (String, RemoteFile)>,
}

const NAME: &str = "joy name 1";

impl<R: Remote> Locked<R> {
    pub fn new(inner: R, key: Key, id: String) -> Self {
        Self {
            inner,
            key,
            id,
            known: BTreeMap::new(),
        }
    }

    fn seal_name(&self, path: &str, sum: &str) -> AppResult<String> {
        let about = format!("{NAME} {}", self.id);
        let plain = format!("{sum}{path}");
        Ok(URL_SAFE_NO_PAD.encode(seal(&self.key, &about, plain.as_bytes())?))
    }

    /// The path in the book and the sum of what is inside.
    fn read_name(&self, name: &str) -> Option<(String, String)> {
        let about = format!("{NAME} {}", self.id);
        let plain = unseal(&self.key, &about, &URL_SAFE_NO_PAD.decode(name).ok()?)?;
        let plain = String::from_utf8(plain).ok()?;
        let (sum, path) = plain.split_at_checked(64)?;
        Some((path.into(), sum.into()))
    }

    fn about_file(&self, path: &str) -> String {
        format!("joy file 1 {} {path}", self.id)
    }

    fn known(&self, file: &RemoteFile) -> AppResult<&(String, RemoteFile)> {
        self.known
            .get(&file.id)
            .ok_or_else(|| AppError::new("That file is no longer in Google Drive."))
    }
}

impl<R: Remote> Remote for Locked<R> {
    async fn list(&mut self) -> AppResult<Listing> {
        let sealed = self.inner.list().await?;
        self.known.clear();
        let mut found: Vec<(String, RemoteFile)> = Vec::new();
        for (name, file) in sealed.files.into_iter().chain(sealed.doubles) {
            if name == LOCK {
                continue;
            }
            // Leaving a file out would read as "the writer deleted it", so an unknown one stops here.
            let Some((path, sum)) = self.read_name(&name) else {
                return Err(AppError::new(
                    "This book's folder in Google Drive has a file that Joy did not encrypt, or that was changed. Nothing on this device was changed.",
                ));
            };
            let plain = RemoteFile {
                id: file.id.clone(),
                sha: sum,
            };
            self.known.insert(file.id.clone(), (path.clone(), file));
            found.push((path, plain));
        }
        // Every device must choose the same one of two files with one path.
        found.sort_by(|a, b| a.1.id.cmp(&b.1.id));
        let mut listing = Listing::default();
        for (path, file) in found {
            if listing.files.contains_key(&path) {
                listing.doubles.push((path, file));
            } else {
                listing.files.insert(path, file);
            }
        }
        Ok(listing)
    }

    async fn download(&self, file: &RemoteFile) -> AppResult<Vec<u8>> {
        let (path, sealed) = self.known(file)?;
        let bytes = self.inner.download(sealed).await?;
        unseal(&self.key, &self.about_file(path), &bytes)
            .filter(|plain| sha(plain) == file.sha)
            .ok_or_else(|| {
                AppError::new(
                    "A file of this book in Google Drive is damaged or was changed by something other than Joy, so it was not used.",
                )
            })
    }

    /// The folders of a book say what is in it, so they are part of the sealed names.
    async fn make_folders(&mut self, _: &[String]) -> AppResult<()> {
        Ok(())
    }

    async fn create(&self, path: &str, bytes: Vec<u8>) -> AppResult<()> {
        let name = self.seal_name(path, &sha(&bytes))?;
        let sealed = seal(&self.key, &self.about_file(path), &bytes)?;
        self.inner.create(&name, sealed).await
    }

    async fn replace(&self, old: &RemoteFile, path: &str, bytes: Vec<u8>) -> AppResult<bool> {
        let (_, inside) = self.known(old)?;
        let name = self.seal_name(path, &sha(&bytes))?;
        let sealed = seal(&self.key, &self.about_file(path), &bytes)?;
        self.inner.replace(inside, &name, sealed).await
    }

    async fn trash(&self, old: &RemoteFile) -> AppResult<bool> {
        self.inner.trash(&self.known(old)?.1).await
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const WORDS: &str = "copper lantern quiet river";

    #[test]
    fn opens_with_the_passphrase_or_the_code_and_nothing_else() {
        let (lock, key, code) = LockFile::new(WORDS).unwrap();
        let lock = LockFile::read(&lock.bytes().unwrap()).unwrap();
        assert_eq!(lock.open(WORDS).unwrap().0, key.0);
        assert_eq!(code.len(), 39);
        assert_eq!(lock.open(&code).unwrap().0, key.0);
        // Read from paper: small letters, spaces, and an O for a zero.
        let typed = code.to_lowercase().replace('-', " ").replace('0', "o");
        assert_eq!(lock.open(&typed).unwrap().0, key.0);
        for wrong in ["", "copper lantern quiet rivers", &code[..38]] {
            assert!(lock.open(wrong).is_err(), "{wrong}");
        }
        let file = String::from_utf8(lock.bytes().unwrap()).unwrap();
        assert!(!file.contains("copper") && !file.contains(&code));
        assert!(!file.contains(key.to_text().as_str()));
    }

    #[test]
    fn a_new_passphrase_keeps_the_book_and_shuts_out_the_old_one() {
        let (lock, key, code) = LockFile::new(WORDS).unwrap();
        let (next, new_code) = LockFile::around(&key, lock.id, "another set of words").unwrap();
        assert_eq!(next.open("another set of words").unwrap().0, key.0);
        assert_eq!(next.open(&new_code).unwrap().0, key.0);
        assert!(next.open(WORDS).is_err() && next.open(&code).is_err());
    }

    #[test]
    fn a_short_passphrase_and_a_hostile_lock_are_refused() {
        assert!(LockFile::new("elevenchars").is_err());
        let (lock, ..) = LockFile::new(WORDS).unwrap();
        let mut greedy = lock.clone();
        greedy.cost.memory = u32::MAX;
        assert!(greedy.open(WORDS).is_err());
        let mut odd = lock;
        odd.id = "../../elsewhere".into();
        assert!(LockFile::read(&odd.bytes().unwrap()).is_err());
        assert!(LockFile::read(b"{}").is_err());
    }

    #[test]
    fn a_changed_byte_or_another_place_is_noticed() {
        let key = Key(random::<32>().unwrap());
        let sealed = seal(&key, "here", b"Mara crossed the square.").unwrap();
        assert_ne!(
            sealed,
            seal(&key, "here", b"Mara crossed the square.").unwrap()
        );
        assert_eq!(
            unseal(&key, "here", &sealed).unwrap(),
            b"Mara crossed the square."
        );
        assert!(unseal(&key, "there", &sealed).is_none());
        for at in [0, NONCE, sealed.len() - 1] {
            let mut bent = sealed.clone();
            bent[at] ^= 1;
            assert!(unseal(&key, "here", &bent).is_none());
        }
        assert!(unseal(&key, "here", b"short").is_none());
        assert!(Key::from_text(&key.to_text()).unwrap().0 == key.0);
        assert!(Key::from_text("AAAA").is_err());
    }
}
