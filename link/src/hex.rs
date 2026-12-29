pub fn encode(bytes: &[u8]) -> String {
  bytes.iter().map(|byte| format!("{byte:02x}")).collect()
}

pub fn decode(text: &str) -> Option<Vec<u8>> {
  if !text.is_ascii() || text.len() % 2 != 0 {
    return None;
  }

  (0..text.len()).step_by(2).map(|at| u8::from_str_radix(&text[at..at + 2], 16).ok()).collect()
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn text_that_is_not_hexadecimal_is_refused() {
    // Its length is even, but its characters don't end where two bytes do
    assert_eq!(decode("aéa"), None);
    assert_eq!(decode("zz"), None);
  }
}
