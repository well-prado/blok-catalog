// The chat window. <script src="https://<your app>/chat/widget.js" data-title="Help" defer></script> puts a button in the
// corner of any page; data-target="#place" draws the chat inside an element instead. It keeps its styles to itself (shadow
// DOM), takes no library, and writes what the assistant says as text, never as HTML. Every data-* it takes is in the README.
(() => {
  const script = document.currentScript;
  if (!script || window.__blokChat) return;
  window.__blokChat = true;
  const base = script.src.replace(/\/widget\.js.*$/, "");
  const given = script.dataset;

  const TEXTS = {
    en: {
      title: "Chat", greeting: "Hi! How can I help?", placeholder: "Write a message", send: "Send", open: "Open the chat", close: "Close the chat",
      again: "Start again", againAsk: "Delete this conversation and start again?", yes: "Delete", no: "Keep", retry: "Try again", you: "You", them: "Assistant",
      failed: "The answer did not come.", busy: "Too many messages: wait a few minutes.", waiting: "A person is looking at this. The answer will show up here.",
    },
    pt: {
      title: "Chat", greeting: "Oi! Como posso ajudar?", placeholder: "Escreva uma mensagem", send: "Enviar", open: "Abrir a conversa", close: "Fechar a conversa",
      again: "Recomeçar", againAsk: "Apagar esta conversa e recomeçar?", yes: "Apagar", no: "Manter", retry: "Tentar de novo", you: "Você", them: "Assistente",
      failed: "A resposta não chegou.", busy: "Muitas mensagens: espere alguns minutos.", waiting: "Uma pessoa está vendo isto. A resposta aparece aqui.",
    },
  };
  const lang = (given.lang || document.documentElement.lang || navigator.language || "en").slice(0, 2).toLowerCase();
  const text = { ...TEXTS.en, ...TEXTS[lang] };
  for (const key of Object.keys(text)) if (given[key]) text[key] = given[key];

  // The session stays in this browser, or in this page alone when the browser keeps nothing.
  const KEY = `blok-chat:${base}`;
  let session = null;
  const load = () => {
    try {
      return JSON.parse(localStorage.getItem(KEY)) || session;
    } catch {
      return session;
    }
  };
  const store = (value) => {
    session = value;
    try {
      if (value) localStorage.setItem(KEY, JSON.stringify(value));
      else localStorage.removeItem(KEY);
    } catch {}
  };

  const el = (tag, props = {}, ...children) => {
    const { attrs = {}, ...rest } = props;
    const node = Object.assign(document.createElement(tag), rest);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
    node.append(...children);
    return node;
  };
  const icon = (path) => {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    for (const [k, v] of Object.entries({ viewBox: "0 0 24 24", width: 22, height: 22, fill: "none", stroke: "currentColor", "stroke-width": 1.8, "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true" })) svg.setAttribute(k, v);
    const p = document.createElementNS("http://www.w3.org/2000/svg", "path");
    p.setAttribute("d", path);
    svg.append(p);
    return svg;
  };

  const CSS = `
    :host { all: initial; }
    * { box-sizing: border-box; font: inherit; }
    .root { --bg: #fff; --ink: #1c1f23; --soft: #f0f1f3; --line: #d9dce1; --mute: #5b6169; font: 400 15px/1.45 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; color: var(--ink); }
    .root[data-theme="dark"] { --bg: #17191c; --ink: #eceef0; --soft: #262a2f; --line: #383d44; --mute: #a5abb3; }
    button { border: 0; background: none; color: inherit; cursor: pointer; padding: 0; }
    :focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
    [hidden] { display: none !important; }
    .launch { position: fixed; bottom: 20px; z-index: 2147483000; width: 56px; height: 56px; border-radius: 50%; display: grid; place-items: center; background: var(--brand); color: var(--on-brand); box-shadow: 0 4px 14px rgb(0 0 0 / .22); }
    .launch svg { width: 26px; height: 26px; }
    .panel { display: flex; flex-direction: column; background: var(--bg); overflow: hidden; }
    .floating .panel { position: fixed; bottom: 88px; z-index: 2147483000; width: 376px; height: min(600px, calc(100dvh - 108px)); border: 1px solid var(--line); border-radius: 14px; box-shadow: 0 12px 36px rgb(0 0 0 / .18); }
    .right .launch, .right .panel { right: 20px; }
    .left .launch, .left .panel { left: 20px; }
    .inline, .inline .panel { height: 100%; }
    .inline .panel { min-height: 320px; border: 1px solid var(--line); border-radius: 14px; }
    header { display: flex; align-items: center; gap: 4px; padding: 10px 10px 10px 16px; border-bottom: 1px solid var(--line); }
    h2 { margin: 0; flex: 1; font-weight: 600; font-size: 16px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    header button { height: 36px; min-width: 36px; display: grid; place-items: center; border-radius: 8px; color: var(--mute); }
    header button:hover { background: var(--soft); color: var(--ink); }
    .log { flex: 1; overflow-y: auto; overscroll-behavior: contain; padding: 16px; display: flex; flex-direction: column; gap: 10px; }
    .msg { max-width: 85%; padding: 9px 13px; border-radius: 14px; white-space: pre-wrap; overflow-wrap: anywhere; }
    .assistant { align-self: flex-start; background: var(--soft); border-bottom-left-radius: 4px; }
    .user { align-self: flex-end; background: var(--brand); color: var(--on-brand); border-bottom-right-radius: 4px; }
    .msg a { color: inherit; }
    .who { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
    .note { align-self: stretch; display: flex; flex-wrap: wrap; align-items: center; gap: 4px 12px; color: var(--mute); font-size: 14px; }
    .note button { min-height: 32px; font-weight: 600; color: var(--ink); text-decoration: underline; text-underline-offset: 3px; }
    .dots { display: inline-flex; gap: 4px; height: 1.45em; align-items: center; }
    .dots i { width: 6px; height: 6px; border-radius: 50%; background: var(--mute); animation: blink 1.2s infinite both; }
    .dots i:nth-child(2) { animation-delay: .2s; }
    .dots i:nth-child(3) { animation-delay: .4s; }
    @keyframes blink { 0%, 80%, 100% { opacity: .25; } 40% { opacity: 1; } }
    form { display: flex; align-items: flex-end; gap: 8px; padding: 10px; border-top: 1px solid var(--line); }
    textarea { flex: 1; resize: none; min-height: 40px; max-height: 132px; padding: 9px 12px; border: 1px solid var(--line); border-radius: 10px; background: var(--bg); color: var(--ink); font-size: 16px; line-height: 20px; }
    textarea::placeholder { color: var(--mute); opacity: 1; }
    form button { width: 40px; height: 40px; flex: none; display: grid; place-items: center; border-radius: 10px; background: var(--brand); color: var(--on-brand); }
    form button[aria-disabled="true"] { background: var(--soft); color: var(--mute); cursor: default; }
    @media (max-width: 480px) {
      .floating .panel { inset: 0; width: auto; height: auto; border: 0; border-radius: 0; padding-bottom: env(safe-area-inset-bottom); }
      .floating.is-open .launch { display: none; }
    }
    @media (prefers-reduced-motion: reduce) { .dots i { animation: none; opacity: .6; } }
  `;

  // Black or white, whichever reads better on the colour given.
  const readable = (color) => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.179 ? "#000" : "#fff";
  };
  const brand = /^#[0-9a-f]{6}$/i.test(given.color || "") ? given.color : "#1f5eff";

  function start() {
    const target = given.target ? document.querySelector(given.target) : null;
    if (given.target && !target) return console.error(`chat: there is no ${given.target} on this page`);
    const host = el("div");
    if (target) host.style.height = "100%";
    const shadow = host.attachShadow({ mode: "open" });
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(CSS);
    shadow.adoptedStyleSheets = [sheet];

    const log = el("div", { className: "log", tabIndex: 0, attrs: { role: "log", "aria-live": "polite", "aria-label": text.title } });
    const field = el("textarea", { rows: 1, maxLength: 4000, placeholder: text.placeholder, attrs: { "aria-label": text.placeholder } });
    const send = el("button", { type: "submit", title: text.send, attrs: { "aria-label": text.send } }, icon("M12 19V5M5 12l7-7 7 7"));
    const form = el("form", {}, field, send);
    const again = el("button", { type: "button", hidden: true, title: text.again, attrs: { "aria-label": text.again } }, icon("M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5"));
    const close = el("button", { type: "button", hidden: !!target, title: text.close, attrs: { "aria-label": text.close } }, icon("M6 6l12 12M18 6L6 18"));
    const panel = el("section", { id: "panel", className: "panel", hidden: !target, attrs: { role: target ? "region" : "dialog", "aria-label": text.title } }, el("header", {}, el("h2", { textContent: text.title }), again, close), log, form);
    const launch = el("button", { type: "button", className: "launch", hidden: !!target, title: text.open, attrs: { "aria-label": text.open, "aria-expanded": "false", "aria-controls": "panel" } }, icon("M21 12a8 8 0 0 1-11.6 7.1L4 20.5l1.4-4.6A8 8 0 1 1 21 12z"));
    const root = el("div", { className: `root ${target ? "inline" : "floating"} ${given.position === "left" ? "left" : "right"}` }, panel, launch);
    const dark = given.theme === "dark" || (given.theme === "auto" && matchMedia("(prefers-color-scheme: dark)").matches);
    if (dark) root.dataset.theme = "dark";
    root.style.setProperty("--brand", brand);
    root.style.setProperty("--on-brand", readable(brand));
    root.style.setProperty("--focus", dark ? "#fff" : "#1c1f23");
    shadow.append(root);
    (target || document.body).append(host);

    let busy = false;
    let loaded = false;
    let last = 0; // the number of the last message seen
    let turn = 0; // grows when the conversation starts again: what an older one still sends is dropped
    const paint = () => send.setAttribute("aria-disabled", String(busy || !field.value.trim()));
    const nearEnd = () => log.scrollHeight - log.scrollTop - log.clientHeight < 80;
    const toEnd = () => (log.scrollTop = log.scrollHeight);

    // Text, with its https:// addresses as links.
    function write(node, value) {
      node.replaceChildren(
        ...value.split(/(https?:\/\/[^\s<>"]*[^\s<>".,;:!?)\]'])/).map((part, i) => (i % 2 ? el("a", { href: part, textContent: part, target: "_blank", rel: "noopener noreferrer nofollow" }) : part)),
      );
    }
    function bubble(role, value) {
      const said = el("span");
      if (value !== undefined) write(said, value);
      log.append(el("div", { className: `msg ${role}` }, el("span", { className: "who", textContent: `${role === "user" ? text.you : text.them}: ` }), said));
      again.hidden = log.querySelector(".user") === null;
      return said;
    }
    function note(message, label, act) {
      const line = el("div", { className: "note", attrs: { role: "status" } }, el("span", { textContent: message }));
      if (label) line.append(el("button", { type: "button", textContent: label, onclick: () => (line.remove(), act()) }));
      log.append(line);
      toEnd();
      return line;
    }
    function clear() {
      log.replaceChildren();
      last = 0;
      bubble("assistant", text.greeting);
    }

    const call = (path, options = {}) =>
      fetch(base + path, { ...options, credentials: "omit", headers: { ...(options.body && { "content-type": "application/json" }), ...(load() && { "x-chat-token": load().token }) } });

    async function history() {
      loaded = true;
      clear();
      if (!load()) return;
      log.setAttribute("aria-live", "off"); // what was said before is not news
      try {
        const res = await call("/messages");
        if (res.status === 401) return store(null);
        if (!res.ok) throw new Error();
        const { messages } = await res.json();
        for (const m of messages) {
          bubble(m.role, m.text);
          last = Math.max(last, m.seq);
        }
        const end = messages.at(-1);
        if (end?.role === "user") note(text.failed, text.retry, () => ask(end.id, end.text));
      } catch {
        loaded = false;
        note(text.failed, text.retry, history);
      } finally {
        toEnd();
        setTimeout(() => log.setAttribute("aria-live", "polite"), 200);
      }
    }

    // An answer that comes later: one request after the other, each held by the server until there is something.
    async function wait(line, mine) {
      for (let fails = 0; fails < 5 && host.isConnected && mine === turn; ) {
        try {
          const res = await call(`/updates/${load().visitor}?after=${last}`);
          if (!res.ok) throw new Error();
          const { messages } = await res.json();
          fails = 0;
          if (mine !== turn) return;
          for (const m of messages) {
            line.remove();
            bubble("assistant", m.text);
            last = Math.max(last, m.seq);
          }
          if (messages.length) return toEnd();
        } catch {
          await new Promise((next) => setTimeout(next, 2000 * ++fails));
        }
      }
    }

    async function* events(res) {
      const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
      let rest = "";
      for (let part = await reader.read(); !part.done; part = await reader.read()) {
        const found = (rest + part.value.replaceAll("\r", "")).split("\n\n");
        rest = found.pop();
        for (const one of found) {
          const lines = one.split("\n");
          const of = (name) => lines.filter((l) => l.startsWith(`${name}:`)).map((l) => l.slice(name.length + 1).trimStart()).join("\n");
          if (of("data")) yield { event: of("event"), data: JSON.parse(of("data")) };
        }
      }
    }

    async function ask(id, message, renewed = false) {
      const mine = turn;
      busy = true;
      paint();
      log.setAttribute("aria-busy", "true"); // a screen reader reads the whole answer once, not word by word
      const said = bubble("assistant");
      const place = said.parentElement;
      said.append(el("span", { className: "dots" }, el("i"), el("i"), el("i")));
      toEnd();
      let [answer, done, problem] = ["", null, text.failed];
      try {
        if (!load()) {
          const res = await call("/session", { method: "POST" });
          if (res.status === 429) problem = text.busy;
          if (!res.ok) throw new Error();
          store(await res.json());
        }
        const res = await call("/messages", { method: "POST", body: JSON.stringify({ id, text: message }) });
        if (res.status === 401 && !renewed) {
          store(null);
          place.remove();
          return await ask(id, message, true);
        }
        if (res.status === 429) problem = text.busy;
        if (!res.ok || !/event-stream/.test(res.headers.get("content-type"))) throw new Error();
        for await (const { event, data } of events(res)) {
          if (mine !== turn) return;
          const follow = nearEnd();
          if (event === "delta") write(said, (answer += data.text));
          if (event === "done") done = data;
          if (event === "error") throw new Error();
          if (follow) toEnd();
        }
        if (!done) throw new Error();
        if (done.text === null || done.text === undefined) {
          place.remove();
          wait(note(text.waiting), mine);
        } else write(said, done.text);
      } catch {
        if (mine !== turn) return;
        place.remove();
        note(problem, text.retry, () => ask(id, message));
      } finally {
        if (mine === turn) {
          busy = false;
          paint();
          log.setAttribute("aria-busy", "false");
        }
      }
    }

    function open(yes) {
      panel.hidden = !yes;
      root.classList.toggle("is-open", yes);
      launch.setAttribute("aria-expanded", String(yes));
      launch.setAttribute("aria-label", yes ? text.close : text.open);
      launch.title = yes ? text.close : text.open;
      if (yes && !loaded) history();
      if (yes) toEnd();
      (yes ? field : launch).focus();
    }
    const grow = () => {
      field.style.height = "auto";
      field.style.height = `${Math.min(field.scrollHeight + 2, 132)}px`;
    };

    launch.onclick = () => open(panel.hidden);
    close.onclick = () => open(false);
    panel.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && !target) open(false);
      e.stopPropagation(); // the page's own shortcuts do not run while somebody writes here
    });
    field.oninput = () => (paint(), grow());
    field.onkeydown = (e) => {
      if (e.key !== "Enter" || e.shiftKey || e.isComposing) return;
      e.preventDefault();
      form.requestSubmit();
    };
    form.onsubmit = (e) => {
      e.preventDefault();
      const message = field.value.trim();
      if (busy || !message) return;
      log.querySelectorAll(".note").forEach((n) => n.querySelector("button") && n.remove());
      bubble("user", message);
      field.value = "";
      grow();
      field.focus();
      const id = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");
      ask(id, message);
    };
    again.onclick = () => {
      if (log.querySelector(".sure")) return;
      const line = note(text.againAsk, text.yes, async () => {
        turn++;
        busy = false;
        log.setAttribute("aria-busy", "false");
        const gone = load() ? call("/session", { method: "DELETE" }) : Promise.resolve();
        store(null);
        clear();
        paint();
        field.focus();
        await gone.catch(() => {});
      });
      line.classList.add("sure");
      line.append(el("button", { type: "button", textContent: text.no, onclick: () => (line.remove(), field.focus()) }));
      line.querySelector("button").focus();
    };
    paint();
    if (target) history();
  }

  if (document.body) start();
  else document.addEventListener("DOMContentLoaded", start);
})();
