//! Trạng thái dùng chung giữa các command.

use std::collections::hash_map::DefaultHasher;
use std::collections::HashMap;
use std::hash::{Hash, Hasher};
use std::sync::{Mutex, RwLock, RwLockReadGuard, RwLockWriteGuard};

use notify::RecommendedWatcher;

use crate::config::AppConfig;
use crate::index::VaultIndex;
use crate::vault::Vault;

pub fn content_hash(s: &str) -> u64 {
    let mut h = DefaultHasher::new();
    s.hash(&mut h);
    h.finish()
}

pub struct AppState {
    pub vault: RwLock<Vault>,
    pub config: RwLock<AppConfig>,
    pub index: RwLock<VaultIndex>,
    /// key -> hash nội dung app vừa ghi; watcher bỏ qua sự kiện có cùng hash.
    pub internal_writes: Mutex<HashMap<String, u64>>,
    pub watcher: Mutex<Option<RecommendedWatcher>>,
    /// Chuỗi phím tắt toàn cục đang đăng ký.
    pub hotkey: Mutex<Option<String>>,
    /// Tuần tự hóa các thao tác đọc-sửa-ghi file để tránh ghi đè lẫn nhau.
    pub io: Mutex<()>,
}

impl AppState {
    pub fn new(vault: Vault, config: AppConfig, index: VaultIndex) -> Self {
        Self {
            vault: RwLock::new(vault),
            config: RwLock::new(config),
            index: RwLock::new(index),
            internal_writes: Mutex::new(HashMap::new()),
            watcher: Mutex::new(None),
            hotkey: Mutex::new(None),
            io: Mutex::new(()),
        }
    }

    pub fn vault(&self) -> Vault {
        self.vault.read().unwrap_or_else(|e| e.into_inner()).clone()
    }

    pub fn config(&self) -> AppConfig {
        self.config.read().unwrap_or_else(|e| e.into_inner()).clone()
    }

    pub fn index_read(&self) -> RwLockReadGuard<'_, VaultIndex> {
        self.index.read().unwrap_or_else(|e| e.into_inner())
    }

    pub fn index_write(&self) -> RwLockWriteGuard<'_, VaultIndex> {
        self.index.write().unwrap_or_else(|e| e.into_inner())
    }

    pub fn io_lock(&self) -> std::sync::MutexGuard<'_, ()> {
        self.io.lock().unwrap_or_else(|e| e.into_inner())
    }

    pub fn is_internal_write(&self, key: &str, hash: u64) -> bool {
        self.internal_writes
            .lock()
            .map(|m| m.get(key) == Some(&hash))
            .unwrap_or(false)
    }

    /// Ghi atomic + ghi nhận hash (chống vòng lặp watcher) + cập nhật index.
    pub fn write_note(&self, vault: &Vault, key: &str, content: &str) -> Result<u64, String> {
        if let Ok(mut m) = self.internal_writes.lock() {
            m.insert(key.to_string(), content_hash(content));
        }
        let ms = vault.write(key, content)?;
        self.index_write().update(vault, key, content);
        Ok(ms)
    }
}
