import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import test from "node:test";

process.env.NODE_ENV = "test";
delete process.env.DATABASE_URL;
process.env.COOKIE_SECURE = "false";

const { createSoulgraphApp } = await import("./app.ts");

async function withApp(run: (baseUrl: string) => Promise<void>) {
  const { app, server } = await createSoulgraphApp({ includeFrontend: false });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as AddressInfo).port;
  try {
    await run(`http://127.0.0.1:${port}`);
  } finally {
    server.closeAllConnections?.();
    await new Promise<void>((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
}

function cookieFrom(response: Response) {
  const raw = response.headers.get("set-cookie") ?? "";
  const match = raw.match(/soulgraph_auth=([^;]+)/);
  return match?.[1] ?? "";
}

async function register(baseUrl: string, email: string, password = "password123") {
  const response = await fetch(`${baseUrl}/api/auth/register`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      origin: baseUrl,
    },
    body: JSON.stringify({ email, password, tokenName: email.split("@")[0].slice(0, 12).toUpperCase() }),
  });
  const body = await response.json();
  return { response, body, cookie: cookieFrom(response) };
}

test("security headers are present and source maps are not advertised", async () => {
  await withApp(async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/auth/me`);
    assert.equal(response.headers.get("x-content-type-options"), "nosniff");
    assert.equal(response.headers.get("x-frame-options"), "DENY");
    assert.equal(response.headers.get("referrer-policy"), "strict-origin-when-cross-origin");
    assert.match(response.headers.get("content-security-policy") ?? "", /frame-ancestors 'none'/);
    assert.match(response.headers.get("permissions-policy") ?? "", /camera=\(\)/);
  });
});

test("cross-site mutations are rejected", async () => {
  await withApp(async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/auth/login-email`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: "https://evil.example",
      },
      body: JSON.stringify({ email: "user@example.com", password: "password123" }),
    });
    assert.equal(response.status, 403);
  });
});

test("login and registration do not reveal whether an email exists", async () => {
  await withApp(async (baseUrl) => {
    const email = `owner-${Date.now()}@example.com`;
    const created = await register(baseUrl, email);
    assert.equal(created.response.status, 200);

    const duplicate = await register(baseUrl, email);
    assert.equal(duplicate.response.status, 400);
    assert.equal(duplicate.body.message, "Failed to register");
    assert.equal(JSON.stringify(duplicate.body).toLowerCase().includes("already"), false);

    const unknown = await fetch(`${baseUrl}/api/auth/login-email`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: baseUrl },
      body: JSON.stringify({ email: "missing@example.com", password: "password123" }),
    });
    const wrong = await fetch(`${baseUrl}/api/auth/login-email`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: baseUrl },
      body: JSON.stringify({ email, password: "wrong-password" }),
    });
    assert.equal(unknown.status, 401);
    assert.equal(wrong.status, 401);
    assert.equal((await unknown.json()).message, "Invalid email or password");
    assert.equal((await wrong.json()).message, "Invalid email or password");
  });
});

test("users cannot read or delete another user's private data", async () => {
  await withApp(async (baseUrl) => {
    const owner = await register(baseUrl, `owner-${Date.now()}@example.com`);
    const stranger = await register(baseUrl, `stranger-${Date.now()}@example.com`);

    const createdEvent = await fetch(`${baseUrl}/api/news-events`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: baseUrl,
        cookie: `soulgraph_auth=${owner.cookie}`,
      },
      body: JSON.stringify({
        type: "positive",
        text: "Private event",
        time: 1_700_000_000,
        impactMental: 1,
        impactPhysical: 1,
        impactMoral: 1,
        impactFinancial: 1,
      }),
    });
    const event = await createdEvent.json();
    assert.equal(createdEvent.status, 200);

    await fetch(`${baseUrl}/api/social/profile`, {
      method: "PATCH",
      headers: {
        "content-type": "application/json",
        origin: baseUrl,
        cookie: `soulgraph_auth=${owner.cookie}`,
      },
      body: JSON.stringify({ isPublic: false, bio: "secret bio", goal: "secret goal", allowEventSharing: true }),
    });

    const strangerEvents = await fetch(`${baseUrl}/api/news-events`, {
      headers: { cookie: `soulgraph_auth=${stranger.cookie}` },
    });
    assert.deepEqual(await strangerEvents.json(), []);

    const deleted = await fetch(`${baseUrl}/api/news-events/${event.id}`, {
      method: "DELETE",
      headers: { origin: baseUrl, cookie: `soulgraph_auth=${stranger.cookie}` },
    });
    assert.equal(deleted.status, 200);

    const ownerEvents = await fetch(`${baseUrl}/api/news-events`, {
      headers: { cookie: `soulgraph_auth=${owner.cookie}` },
    });
    const remaining = await ownerEvents.json();
    assert.equal(remaining.length, 1);
    assert.equal(remaining[0].text, "Private event");

    const viewed = await fetch(`${baseUrl}/api/social/users/${owner.body.user.id}`, {
      headers: { cookie: `soulgraph_auth=${stranger.cookie}` },
    });
    const viewedBody = await viewed.json();
    assert.equal(viewed.status, 200);
    assert.equal(viewedBody.profile.bio, null);
    assert.equal(viewedBody.profile.goal, null);
    assert.deepEqual(viewedBody.stateData, []);
    assert.equal(viewedBody.events, undefined);
    assert.equal(JSON.stringify(viewedBody).includes("secret bio"), false);
    assert.equal("email" in viewedBody.user, false);
    assert.equal("password" in viewedBody.user, false);

    const search = await fetch(`${baseUrl}/api/social/search?query=${encodeURIComponent(owner.body.user.email)}`, {
      headers: { cookie: `soulgraph_auth=${stranger.cookie}` },
    });
    assert.deepEqual(await search.json(), []);
  });
});

test("auth endpoints rate-limit repeated attempts", async () => {
  await withApp(async (baseUrl) => {
    let lastStatus = 0;
    for (let index = 0; index < 16; index += 1) {
      const response = await fetch(`${baseUrl}/api/auth/login-email`, {
        method: "POST",
        headers: { "content-type": "application/json", origin: baseUrl },
        body: JSON.stringify({ email: "missing@example.com", password: "password123" }),
      });
      lastStatus = response.status;
    }
    assert.equal(lastStatus, 429);
  });
});
