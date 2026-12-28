use std::collections::HashMap;

use zbus::OwnedVariant;

/// What a program reports about itself. Many leave parts out, or use other types than they should.
#[derive(Default)]
pub struct Properties(HashMap<String, OwnedVariant>);

impl Properties {
  pub fn new(values: HashMap<String, OwnedVariant>) -> Self {
    Self(values)
  }

  pub fn get<T: TryFrom<OwnedVariant>>(&self, key: &str) -> Option<T> {
    self.0.get(key)?.try_clone().ok()?.try_into().ok()
  }

  pub fn has(&self, key: &str) -> bool {
    self.0.contains_key(key)
  }

  pub fn flag(&self, key: &str) -> bool {
    self.get(key).unwrap_or(false)
  }

  /// Properties inside a property. Empty when missing.
  pub fn group(&self, key: &str) -> Self {
    self.get(key).map(Self).unwrap_or_default()
  }
}
