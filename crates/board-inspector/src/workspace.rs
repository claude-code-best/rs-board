//! Read model shared by the NSH workspace and the HTML inspector. Routes
//! select a fixed set of Board queries, never an arbitrary upstream URL.
use super::{render::Page, *};
use axum::http::Uri;

pub(super) const TASK_FILTERS: &[&str] =
    &["channel", "state", "label", "by", "owner", "for", "needs"];
pub(super) const ACTIVITY_FILTERS: &[&str] =
    &["text", "label", "by", "from", "mentions", "channel"];

impl Page<'_> {
    pub(super) async fn read_thread(&self) -> Result<Value> {
        let id = self.q("thread");
        if id.is_empty() {
            return Ok(Value::Null);
        }
        let query = self.query(&["after"]);
        let mut data = self
            .session
            .get(&format!("/messages/{}?limit=500&{query}", enc(id)))
            .await?;
        let claim = self.session.claim(field(&data["message"], "id"));
        let task = &data["message"]["task"];
        data["canRenew"] = json!(
            task["state"] == "claimed"
                && claim["token"].is_string()
                && claim["epoch"].is_number()
                && claim["epoch"] == task["epoch"]
        );
        Ok(data)
    }

    pub(super) async fn read_settings(&self, name: &str) -> Result<Value> {
        let endpoint = match name {
            "access" => "/grants",
            "sync" => "/syncs",
            "schemas" => "/schemas",
            "schedules" => "/schedules?all=true",
            "watchers" => "/watchers",
            "actors" => "/actors?limit=500",
            _ => return Err(Error::new(404, "not_found", "unknown settings page")),
        };
        self.session.get(endpoint).await
    }

    pub(super) async fn read_feed(&self) -> Result<Value> {
        let path = match self.path.as_str() {
            "/" | "/inbox" => format!(
                "/me/inbox?{}",
                self.query(&["unread", "read", "snoozed", "label", "before"])
            ),
            "/tasks" => {
                let state = if self.q("state").is_empty() {
                    "&state=open"
                } else {
                    ""
                };
                format!(
                    "/tasks?latest=true&limit=500&{}{state}",
                    self.query(TASK_FILTERS)
                )
            }
            "/activity" => format!("/events?last=100&{}", self.query(ACTIVITY_FILTERS)),
            path if path.starts_with("/c/") => format!(
                "/threads?channel={}&{}",
                enc(&path[3..]),
                self.query(&["text", "label", "by", "from", "mentions", "before"])
            ),
            _ => return Err(Error::new(404, "not_found", "unknown Board page")),
        };
        self.session.get(&path).await
    }

    async fn content_model(&self) -> Result<Value> {
        let s = self.session;
        if self.path == "/projects" {
            return s
                .get(&format!("/projects?{}", self.query(&["state", "q"])))
                .await;
        }
        if let Some(id) = self.path.strip_prefix("/projects/") {
            let id = projects::segment(id)?;
            let mut data = s.get(&format!("/projects/{id}")).await?;
            if projects::editable(&data["project"]) {
                match s.get("/projects").await {
                    Ok(mut choices) => data["projects"] = choices["projects"].take(),
                    Err(e) => data["moveFailure"] = json!(e.message),
                }
            }
            return Ok(data);
        }
        if self.path == "/settings" || self.path.starts_with("/settings/") {
            let name = self.path.strip_prefix("/settings/").unwrap_or("access");
            return Ok(json!({"settings":self.read_settings(name).await?}));
        }
        Ok(json!({"feed":self.read_feed().await?}))
    }
}

pub(super) async fn read(s: &Session, uri: Uri) -> Result<Response> {
    if s.writer().is_err() {
        return Ok(Json(json!({"needsProfile":true})).into_response());
    }
    let page = Page::new(s, uri, "", Value::Null);
    let (me, channels, follows, unread, data, thread) = tokio::join!(
        s.get("/me"),
        s.get("/channels?limit=500"),
        s.get("/me/inbox/follows"),
        s.get("/me/inbox?unread=true"),
        page.content_model(),
        page.read_thread()
    );
    // Keep navigation usable even when this particular view is inaccessible.
    let mut model = data.unwrap_or_else(|e| json!({"failure":e.message}));
    model["me"] = me?;
    model["channels"] = channels.unwrap_or_default()["channels"].take();
    model["follows"] = follows.unwrap_or_default()["follows"].take();
    let inbox = unread.unwrap_or_default();
    model["unread"] = inbox["unread"].clone();
    model["unreadChannels"] = list(&inbox, "items")
        .iter()
        .map(|item| item["first"]["channel"].clone())
        .collect();
    match thread {
        Ok(value) => model["thread"] = value,
        Err(e) => model["threadFailure"] = json!(e.message),
    }
    Ok(Json(model).into_response())
}

// The HTML and NSH renderers execute the same command. Translate only the
// navigation envelope and preserve Set-Cookie and attachment bytes.
pub(super) fn command(result: Result<Response>) -> Response {
    match result {
        Ok(response) if response.status().is_redirection() => {
            let mut answer =
                Json(json!({"next":header_value(response.headers(), "location")})).into_response();
            for cookie in response.headers().get_all(header::SET_COOKIE) {
                answer
                    .headers_mut()
                    .append(header::SET_COOKIE, cookie.clone());
            }
            answer
        }
        Ok(response) => response,
        Err(e) => (
            StatusCode::from_u16(e.status).unwrap_or(StatusCode::BAD_GATEWAY),
            Json(json!({"error":{"code":e.code,"message":e.message,"hint":e.details["hint"]}})),
        )
            .into_response(),
    }
}
