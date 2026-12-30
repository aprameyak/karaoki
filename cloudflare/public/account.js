const account = document.getElementById("account");
const speed = document.getElementById("speed");
const save = document.getElementById("save");
const sync = document.getElementById("sync");

function script(src, key) {
  return new Promise((resolve, reject) => {
    const tag = document.createElement("script");
    tag.src = src;
    tag.crossOrigin = "anonymous";
    if (key) tag.dataset.clerkPublishableKey = key;
    tag.onload = resolve;
    tag.onerror = reject;
    document.head.append(tag);
  });
}

async function preferences(session, body) {
  const res = await fetch("/api/speed", {
    method: body ? "PUT" : "GET",
    headers: { Authorization: "Bearer " + (await session.getToken()) },
    body,
  });
  if (!res.ok) throw new Error();
  return res;
}

async function init() {
  const { key } = await (await fetch("/api/config")).json();
  if (!key) return;
  const host = atob(key.split("_")[2]).replace(/\$$/, "");
  const base = "https://" + host + "/npm/@clerk/";
  await script(base + "ui@1/dist/ui.browser.js");
  await script(base + "clerk-js@6/dist/clerk.browser.js", key);
  const clerk = window.Clerk;
  await clerk.load({ ui: { ClerkUI: window.__internal_ClerkUICtor } });
  let current;
  clerk.addListener(async ({ session }) => {
    if (current === session?.id && account.childElementCount) return;
    current = session?.id;
    account.replaceChildren();
    save.hidden = true;
    sync.textContent = "";
    if (!session) {
      const button = document.createElement("button");
      button.textContent = "Sign in";
      button.onclick = () => clerk.openSignIn();
      account.append(button);
      return;
    }
    clerk.mountUserButton(account);
    save.hidden = false;
    save.onclick = async () => {
      try {
        await preferences(session, speed.value);
        sync.textContent = "Speed saved.";
      } catch {
        sync.textContent = "Could not save speed. Try again later.";
      }
    };
    try {
      const value = await (await preferences(session)).json();
      if (session.id === current) {
        speed.value = String(value.speed);
        speed.dispatchEvent(new Event("change"));
      }
    } catch {
      sync.textContent = "Could not load your saved speed.";
    }
  });
}

init().catch(() => {
  account.textContent = "Sign-in unavailable";
});
