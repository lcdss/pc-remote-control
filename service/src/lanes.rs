use std::{
  collections::HashMap,
  hash::Hash,
  sync::{Arc, Mutex, MutexGuard, PoisonError},
};

use futures_util::future::BoxFuture;
use tokio::sync::mpsc::{UnboundedReceiver, UnboundedSender, unbounded_channel};

type Job = BoxFuture<'static, ()>;

/// Runs the jobs of each lane in order, without one lane waiting for another. A lane only exists
/// while it has jobs.
pub struct Lanes<K> {
  open: Arc<Mutex<HashMap<K, UnboundedSender<Job>>>>,
}

impl<K> Default for Lanes<K> {
  fn default() -> Self {
    Self { open: Arc::default() }
  }
}

impl<K: Clone + Eq + Hash + Send + 'static> Lanes<K> {
  pub fn add(&self, lane: K, job: Job) {
    let mut open = lock(&self.open);

    if let Some(jobs) = open.get(&lane) {
      // The lane closes under the same lock, so its worker is still there
      let _ = jobs.send(job);
      return;
    }

    let (sender, jobs) = unbounded_channel();
    let _ = sender.send(job);
    open.insert(lane.clone(), sender);
    tokio::spawn(work(self.open.clone(), lane, jobs));
  }
}

async fn work<K: Eq + Hash>(
  open: Arc<Mutex<HashMap<K, UnboundedSender<Job>>>>,
  lane: K,
  mut jobs: UnboundedReceiver<Job>,
) {
  while let Some(job) = next(&open, &lane, &mut jobs) {
    job.await;
  }
}

fn next<K: Eq + Hash>(
  open: &Mutex<HashMap<K, UnboundedSender<Job>>>,
  lane: &K,
  jobs: &mut UnboundedReceiver<Job>,
) -> Option<Job> {
  let mut open = lock(open);
  let job = jobs.try_recv().ok();

  if job.is_none() {
    open.remove(lane);
  }

  job
}

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
  mutex.lock().unwrap_or_else(PoisonError::into_inner)
}
