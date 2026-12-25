//! Aperion cosmetics: the Minecraft token stays in Rust, the UI only sees JSON.
use crate::State;
use crate::state::Credentials;
use crate::util::fetch::REQWEST_CLIENT;
use base64::Engine;
use base64::prelude::BASE64_STANDARD;
use reqwest::{Method, StatusCode};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Mutex;
use uuid::Uuid;

const BASE: &str = "https://aperion-client.duckdns.org";
static TOKEN: Mutex<Option<(Uuid, String)>> = Mutex::new(None);

fn fail(msg: impl Into<String>) -> crate::Error {
    crate::ErrorKind::OtherError(msg.into()).into()
}

async fn send(method: Method, url: String, body: Option<&Value>, token: Option<&str>) -> crate::Result<(StatusCode, Value)> {
    let mut req = REQWEST_CLIENT.request(method, url);
    if let Some(body) = body { req = req.json(body); }
    if let Some(token) = token { req = req.bearer_auth(token); }
    let res = req.send().await.map_err(|_| fail("Cosmetics server not reachable"))?;
    let status = res.status();
    Ok((status, res.json().await.unwrap_or(Value::Null)))
}

fn checked((status, value): (StatusCode, Value)) -> crate::Result<Value> {
    if status.is_success() { return Ok(value); }
    let msg = value["message"].as_str().or(value["error"].as_str()).or(value["detail"].as_str());
    Err(fail(msg.map_or_else(|| format!("Request failed ({status})"), str::to_owned)))
}

async fn login(creds: &Credentials) -> crate::Result<String> {
    let start = checked(send(Method::POST, format!("{BASE}/client/auth/start"), None, None).await?)?;
    let server_id = start["server_id"].as_str().ok_or_else(|| fail("Invalid server answer"))?;
    let uuid = creds.offline_profile.id;
    let join = json!({"accessToken": creds.access_token, "selectedProfile": uuid.simple().to_string(), "serverId": server_id});
    let (status, _) = send(Method::POST, "https://sessionserver.mojang.com/session/minecraft/join".into(), Some(&join), None).await?;
    if !status.is_success() { return Err(fail("Minecraft sign-in failed. Please sign in to your account again.")); }
    let body = json!({"name": creds.offline_profile.name, "server_id": server_id});
    let verified = checked(send(Method::POST, format!("{BASE}/client/auth/verify"), Some(&body), None).await?)?;
    let token = verified["token"].as_str().ok_or_else(|| fail("Invalid server answer"))?.to_owned();
    *TOKEN.lock().unwrap() = Some((uuid, token.clone()));
    Ok(token)
}

async fn authed(method: Method, path: &str, body: Option<Value>) -> crate::Result<Value> {
    let state = State::get().await?;
    let creds = Credentials::get_default_credential(&state.pool).await?
        .ok_or_else(|| fail("Sign in with a Minecraft account first"))?;
    let cached = TOKEN.lock().unwrap().clone().filter(|(id, _)| *id == creds.offline_profile.id);
    if let Some((_, token)) = cached {
        let answer = send(method.clone(), format!("{BASE}{path}"), body.as_ref(), Some(&token)).await?;
        if answer.0 != StatusCode::UNAUTHORIZED { return checked(answer); }
    }
    let token = login(&creds).await?;
    checked(send(method, format!("{BASE}{path}"), body.as_ref(), Some(&token)).await?)
}

type Loadout = HashMap<String, String>;

/// Per account: what "all instances" wear and which instances have their own set.
#[derive(Default, Serialize, Deserialize)]
#[serde(default)]
struct Saved {
    global: Loadout,
    /// The server currently holds an instance's own set, `global` has to be restored.
    overridden: bool,
    instances: HashMap<String, Loadout>,
}

static LOCK: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());

async fn load() -> crate::Result<(PathBuf, Saved)> {
    let state = State::get().await?;
    let creds = Credentials::get_default_credential(&state.pool).await?
        .ok_or_else(|| fail("Sign in with a Minecraft account first"))?;
    let path = state.directories.settings_dir.join(format!("aperion-cosmetics-{}.json", creds.offline_profile.id.simple()));
    let saved = tokio::fs::read(&path).await.ok()
        .and_then(|bytes| serde_json::from_slice(&bytes).ok())
        .unwrap_or_default();
    Ok((path, saved))
}

async fn save(path: &PathBuf, saved: &Saved) -> crate::Result<()> {
    tokio::fs::write(path, serde_json::to_vec_pretty(saved)?).await
        .map_err(|e| fail(format!("Could not save cosmetics settings: {e}")))
}

async fn server_loadout() -> crate::Result<Loadout> {
    let me = authed(Method::GET, "/client/me", None).await?;
    Ok(serde_json::from_value(me["equipped"].clone()).unwrap_or_default())
}

async fn server_set(slot: &str, id: Option<&String>) -> crate::Result<()> {
    let body = match id { Some(id) => json!({"cosmetic_id": id}), None => json!({"slot": slot}) };
    authed(Method::POST, "/client/equip", Some(body)).await?;
    Ok(())
}

/// `instance = None` means "all instances".
pub async fn me(instance: Option<String>) -> crate::Result<Value> {
    let _guard = LOCK.lock().await;
    let (_, saved) = load().await?;
    let mut me = authed(Method::GET, "/client/me", None).await?;
    let own = instance.as_ref().and_then(|id| saved.instances.get(id));
    me["custom"] = json!(own.is_some());
    if let Some(own) = own {
        me["equipped"] = json!(own);
    } else if saved.overridden {
        me["equipped"] = json!(saved.global);
    }
    Ok(me)
}

pub async fn equip(instance: Option<String>, slot: String, cosmetic_id: Option<String>) -> crate::Result<()> {
    let _guard = LOCK.lock().await;
    let (path, mut saved) = load().await?;
    let target = match instance {
        Some(instance) => {
            if !saved.instances.contains_key(&instance) {
                let base = if saved.overridden { saved.global.clone() } else { server_loadout().await? };
                saved.instances.insert(instance.clone(), base);
            }
            saved.instances.get_mut(&instance)
        }
        None if saved.overridden => Some(&mut saved.global),
        None => None,
    };
    let Some(target) = target else { return server_set(&slot, cosmetic_id.as_ref()).await };
    match cosmetic_id {
        Some(id) => target.insert(slot, id),
        None => target.remove(&slot),
    };
    save(&path, &saved).await
}

pub async fn reset(instance: String) -> crate::Result<()> {
    let _guard = LOCK.lock().await;
    let (path, mut saved) = load().await?;
    saved.instances.remove(&instance);
    save(&path, &saved).await
}

/// Called right before an instance starts.
pub async fn apply(instance: &str) -> crate::Result<()> {
    let _guard = LOCK.lock().await;
    let (path, mut saved) = load().await?;
    let own = saved.instances.get(instance).cloned();
    if own.is_none() && !saved.overridden { return Ok(()); }
    if !saved.overridden { saved.global = server_loadout().await?; }
    let custom = own.is_some();
    let target = own.unwrap_or_else(|| saved.global.clone());
    // Mark first: if a request fails halfway, the next start still restores `global`.
    saved.overridden = true;
    save(&path, &saved).await?;
    for slot in ["cape", "wings", "hat"] {
        server_set(slot, target.get(slot)).await?;
    }
    saved.overridden = custom;
    save(&path, &saved).await
}

/// Textures go through Rust because WebGL would need CORS headers.
pub async fn texture(url: String) -> crate::Result<String> {
    let url = if url.starts_with('/') { format!("{BASE}{url}") } else { url };
    if !url.starts_with(&format!("{BASE}/files/")) { return Err(fail("Unknown texture address")); }
    let bytes = REQWEST_CLIENT.get(url).send().await
        .and_then(reqwest::Response::error_for_status)
        .map_err(|_| fail("Texture not available"))?
        .bytes().await.map_err(|_| fail("Texture not available"))?;
    Ok(format!("data:image/png;base64,{}", BASE64_STANDARD.encode(bytes)))
}

pub async fn redeem(code: String) -> crate::Result<Value> {
    authed(Method::POST, "/client/redeem", Some(json!({"code": code.trim()}))).await
}
