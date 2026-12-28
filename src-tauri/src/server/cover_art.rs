use std::{
  fs::{self, File},
  hash::{DefaultHasher, Hash, Hasher},
  io::{Error, ErrorKind, Read, Result},
  path::{Path, PathBuf},
};

use base64::{engine::general_purpose::STANDARD, Engine};
use tauri::Url;

const MAX_SIZE: u64 = 10 * 1024 * 1024;

pub struct Image {
  pub bytes: Vec<u8>,
  pub mime: &'static str,
}

/// Identifies an image that only this PC can load. Web addresses need no help.
pub fn local_id(url: &str) -> Option<String> {
  if url.is_empty() || is_web(url) {
    return None;
  }

  let mut hasher = DefaultHasher::new();
  url.hash(&mut hasher);

  Some(format!("{:016x}", hasher.finish()))
}

pub fn is_web(url: &str) -> bool {
  url.starts_with("http://") || url.starts_with("https://")
}

pub fn load(url: &str) -> Result<Image> {
  let bytes = match url.strip_prefix("data:") {
    Some(data) => decode(data)?,
    None => read_file(&file_path(url)?)?,
  };
  let mime =
    image_type(&bytes).ok_or_else(|| Error::new(ErrorKind::InvalidData, "not an image"))?;

  Ok(Image { bytes, mime })
}

fn decode(data: &str) -> Result<Vec<u8>> {
  let invalid = || Error::new(ErrorKind::InvalidData, "unsupported data address");
  let (_, encoded) = data.split_once(";base64,").ok_or_else(invalid)?;

  if encoded.len() as u64 / 4 * 3 > MAX_SIZE {
    return Err(ErrorKind::FileTooLarge.into());
  }

  STANDARD.decode(encoded).map_err(|_| invalid())
}

fn file_path(url: &str) -> Result<PathBuf> {
  let url = Url::parse(url).map_err(|err| Error::new(ErrorKind::InvalidInput, err))?;

  url.to_file_path().map_err(|()| Error::new(ErrorKind::InvalidInput, "not a local file"))
}

fn read_file(path: &Path) -> Result<Vec<u8>> {
  // Opening a pipe would wait for a writer
  if !fs::metadata(path)?.is_file() {
    return Err(Error::new(ErrorKind::InvalidInput, "not a regular file"));
  }

  let mut bytes = Vec::new();
  File::open(path)?.take(MAX_SIZE + 1).read_to_end(&mut bytes)?;

  if bytes.len() as u64 > MAX_SIZE {
    return Err(ErrorKind::FileTooLarge.into());
  }

  Ok(bytes)
}

/// Goes by the content, because the name can say anything.
fn image_type(bytes: &[u8]) -> Option<&'static str> {
  match bytes {
    [0x89, b'P', b'N', b'G', ..] => Some("image/png"),
    [0xFF, 0xD8, 0xFF, ..] => Some("image/jpeg"),
    [b'G', b'I', b'F', b'8', ..] => Some("image/gif"),
    [b'R', b'I', b'F', b'F', _, _, _, _, b'W', b'E', b'B', b'P', ..] => Some("image/webp"),
    _ => None,
  }
}

#[cfg(test)]
mod tests {
  use super::*;

  const PNG: [u8; 8] = [0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A];

  fn file_url(name: &str, content: &[u8]) -> String {
    let path = std::env::temp_dir().join(format!("{} {name}", std::process::id()));
    std::fs::write(&path, content).unwrap();

    Url::from_file_path(path).unwrap().into()
  }

  #[test]
  fn loads_images_from_files_and_data_addresses() {
    // The space in the name is escaped in the address
    let from_file = load(&file_url("cover", &PNG)).unwrap();
    let from_data = load("data:image/png;base64,iVBORw0KGgo=").unwrap();

    assert_eq!((from_file.bytes, from_file.mime), (PNG.to_vec(), "image/png"));
    assert_eq!(from_data.bytes, PNG);
  }

  #[test]
  fn refuses_a_file_that_is_not_an_image() {
    assert!(load(&file_url("secret.png", b"password")).is_err());
  }
}
