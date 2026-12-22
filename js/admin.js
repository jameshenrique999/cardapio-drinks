import { SUPABASE_URL, SUPABASE_KEY, ADMIN_USERS, configured } from "./config.js";
import { DRINKS } from "./drinks.js";
import { h, $ } from "./dom.js";

const STATUS = { novo: "Novo", recebido: "Recebido", preparando: "Preparando", concluido: "Concluído", cancelado: "Cancelado" };
const OPEN = ["novo", "recebido", "preparando"];
const FILTERS = { abertos: "Em aberto", ...STATUS, todos: "Todos" };
const PAGE = 1000; // limite de linhas por consulta do Supabase
const INGREDIENTS = Object.fromEntries(DRINKS.map((d) => [d.id, d.ingredients]));

const db = configured ? window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY) : null;
let orders = new Map();
let recipes = {};
let filter = "abertos";
let selected = null;
let channel = null;
let poll = null;
let loaded = false;
let started = false;
let loading = false;
let edits = 0; // mudanças recebidas enquanto uma consulta está em andamento
const fresh = new Set();
const saving = new Set(); // pedidos com troca de status em andamento

// --------------------------------------------------------------------- som
let audio = null;
let soundOn = true;
function updateSoundButton() {
  $("#sound").textContent = soundOn && audio?.state === "running" ? "Som ligado" : "Ativar som";
}
async function unlockSound() {
  audio ??= new (window.AudioContext || window.webkitAudioContext)();
  if (audio.state !== "running") await audio.resume().catch(() => {});
  updateSoundButton();
}
function chime() {
  if (!soundOn || audio?.state !== "running") return;
  [[880, 0], [1174.7, 0.16], [1568, 0.32]].forEach(([freq, at]) => {
    const t = audio.currentTime + at;
    const osc = audio.createOscillator();
    const gain = audio.createGain();
    osc.frequency.value = freq;
    osc.type = "triangle";
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(0.5, t + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.7);
    osc.connect(gain).connect(audio.destination);
    osc.start(t);
    osc.stop(t + 0.75);
  });
}
// O navegador só libera áudio depois de um clique ou toque na página.
document.addEventListener("click", (e) => { if (e.target.id !== "sound") unlockSound(); });
$("#sound").addEventListener("click", async () => {
  if (soundOn && audio?.state === "running") soundOn = false;
  else { soundOn = true; await unlockSound(); chime(); }
  updateSoundButton();
});

// ------------------------------------------------------------------- dados
function announce(order) {
  fresh.add(order.id);
  const total = order.items.reduce((n, i) => n + i.quantity, 0);
  const box = h("button", { class: "alert", type: "button", onclick: () => { box.remove(); filter = "abertos"; open(order.id); } },
    h("strong", {}, `Novo pedido nº ${order.id}`),
    `${order.customer_name}, ${total} ${total === 1 ? "drink" : "drinks"}. Toque para abrir.`);
  $("#alerts").append(box);
  while ($("#alerts").children.length > 3) $("#alerts").firstChild.remove();
  setTimeout(() => box.remove(), 12000);
  setTimeout(() => fresh.delete(order.id), 7000);
}

function receive(rows) {
  const incoming = rows.filter((o) => loaded && !orders.has(o.id) && o.status === "novo");
  for (const row of rows) orders.set(row.id, row);
  incoming.forEach(announce);
  if (incoming.length) chime();
  render();
}

async function load() {
  if (loading) return;
  loading = true;
  const before = edits;
  try {
    if (!Object.keys(recipes).length) {
      const { data, error } = await db.from("recipes").select("drink_id, steps");
      if (error) throw error;
      recipes = Object.fromEntries(data.map((r) => [r.drink_id, r.steps]));
    }
    const { data, error } = await db.from("orders")
      .select("id, customer_name, items, status, created_at").order("id", { ascending: false }).limit(PAGE);
    if (error) throw error;
    if (!started) return;
    // Algo mudou durante a consulta: ela já nasceu velha e a próxima corrige.
    if (loaded && edits !== before) return;
    // Pedidos apagados no banco somem daqui também.
    const ids = new Set(data.map((o) => o.id));
    const top = data[0]?.id ?? 0;
    if (data.length < PAGE) for (const id of orders.keys()) if (!ids.has(id) && id <= top) orders.delete(id);
    if (!data.length) orders.clear();
    receive(data);
    loaded = true;
    $("#load-error").hidden = true;
  } catch (err) {
    console.error(err);
    $("#load-error").textContent = "Não foi possível atualizar os pedidos. Tentando de novo a cada 15 segundos.";
    $("#load-error").hidden = false;
  } finally { loading = false; }
}

function setLive(on) {
  $("#live").textContent = on ? "Ao vivo" : "Reconectando…";
  $("#live").classList.toggle("on", on);
}

function start() {
  if (started) return;
  started = true;
  $("#login").hidden = true;
  $("#panel").hidden = false;
  updateSoundButton();
  render();
  load();
  channel = db.channel("pedidos")
    .on("postgres_changes", { event: "*", schema: "public", table: "orders" }, ({ eventType, new: row, old }) => {
      edits++;
      if (eventType === "DELETE") { orders.delete(old.id); render(); } else receive([row]);
    })
    .subscribe((state) => {
      setLive(state === "SUBSCRIBED");
      if (state === "SUBSCRIBED") load(); // busca o que chegou enquanto estava sem conexão
    });
  // Rede de segurança: se o tempo real cair, os pedidos ainda chegam.
  poll = setInterval(load, 15000);
}

function stop() {
  started = loaded = false;
  clearInterval(poll);
  if (channel) db.removeChannel(channel);
  channel = null;
  orders = new Map();
  recipes = {};
  selected = null;
  $("#alerts").replaceChildren();
  $("#panel").hidden = true;
  $("#login").hidden = false;
  document.title = "Painel do bar";
}
document.addEventListener("visibilitychange", () => { if (!document.hidden && started) load(); });

async function setStatus(order, status) {
  if (saving.has(order.id)) return;
  saving.add(order.id);
  const fromDetail = $("#detail").contains(document.activeElement);
  render();
  if (selected === order.id) $("#detail").querySelectorAll(".statuses button").forEach((b) => { b.disabled = true; });
  edits++;
  const { data, error } = await db.from("orders").update({ status }).eq("id", order.id).select("id, status");
  saving.delete(order.id);
  if (error || !data.length) {
    console.error(error);
    render();
    alert("O status não foi salvo. Confira a internet e tente de novo.");
    return;
  }
  edits++;
  const current = orders.get(order.id);
  if (current) orders.set(order.id, { ...current, status });
  render();
  if (fromDetail) $("#detail").querySelector(".statuses [aria-pressed=true]")?.focus({ preventScroll: true });
}

// -------------------------------------------------------------------- tela
const time = (iso) => new Date(iso).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
const count = (...statuses) => [...orders.values()].filter((o) => statuses.includes(o.status)).length;

function visible() {
  const all = [...orders.values()].sort((a, b) => b.id - a.id);
  if (filter === "todos") return all;
  // Em aberto: quem pediu primeiro aparece primeiro.
  if (filter === "abertos") return all.filter((o) => OPEN.includes(o.status)).reverse();
  return all.filter((o) => o.status === filter);
}

function open(id) {
  selected = id;
  render();
  $("#detail").scrollTop = 0;
}

function orderCard(o) {
  const isOpen = OPEN.includes(o.status);
  const quick = (label, status, style) => h("button", {
    class: `quick ${style}`, type: "button", disabled: saving.has(o.id),
    "aria-label": `${label} pedido nº ${o.id}, ${o.customer_name}`, onclick: () => setStatus(o, status),
  }, label);
  return h("article", {
    class: `order ${o.status} ${fresh.has(o.id) ? "fresh" : ""} ${o.id === selected ? "current" : ""}`, "data-id": o.id,
  }, h("button", { class: "order-open", type: "button", "aria-pressed": String(o.id === selected), onclick: () => open(o.id) },
  h("span", { class: "order-top" },
    h("span", { class: "order-num" }, `Nº ${o.id}`), h("strong", {}, o.customer_name),
    h("span", { class: "order-time" }, time(o.created_at))),
  h("span", { class: "order-items" }, o.items.map((i) =>
    h("span", {}, `${i.quantity}× ${i.name}`, i.notes && h("span", { class: "note" }, `: ${i.notes}`)))),
  h("span", { class: `tag ${o.status}` }, STATUS[o.status])),
  isOpen && h("div", { class: "quicks" }, quick("Concluir", "concluido", "finish"), quick("Cancelar", "cancelado", "cancel")));
}

function detailView(o) {
  if (!o) return [h("p", { class: "when" }, "Abra um pedido para ver o modo de preparo.")];
  return [
    h("button", { class: "btn-text back", type: "button", onclick: () => open(null) }, "Voltar aos pedidos"),
    h("h2", {}, `Nº ${o.id}, ${o.customer_name}`),
    h("p", { class: "when" }, new Date(o.created_at).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })),
    h("div", { class: "statuses", role: "group", "aria-label": "Status do pedido" }, Object.entries(STATUS).map(([key, label]) =>
      h("button", { type: "button", "aria-pressed": String(o.status === key), disabled: o.status === key, onclick: () => setStatus(o, key) }, label))),
    ...o.items.map((i) => h("article", { class: "recipe" },
      h("h3", {}, h("span", {}, `${i.quantity}× `), i.name),
      i.notes && h("p", { class: "note" }, `Observação: ${i.notes}`),
      h("div", { class: "recipe-cols" },
        h("div", {}, h("h4", {}, "Ingredientes para 1 drink"), h("ul", {}, (INGREDIENTS[i.drink_id] || []).map((x) => h("li", {}, x)))),
        h("div", {}, h("h4", {}, "Modo de preparo"), h("ol", {}, (recipes[i.drink_id] || []).map((x) => h("li", {}, x))))))),
  ];
}

let detailKey = "";
function render() {
  const news = count("novo");
  document.title = news ? `(${news}) Painel do bar` : "Painel do bar";

  $("#stats").replaceChildren(...[
    ["Total de pedidos", orders.size], ["Novos", news, news > 0],
    ["Em preparação", count("preparando")], ["Concluídos", count("concluido")],
  ].map(([label, n, hot]) => h("div", { class: hot ? "hot" : "" }, h("dt", {}, label), h("dd", {}, String(n)))));

  $("#filters").replaceChildren(...Object.entries(FILTERS).map(([key, label]) => {
    const n = key === "todos" ? orders.size : key === "abertos" ? count(...OPEN) : count(key);
    return h("button", { type: "button", "aria-pressed": String(filter === key), onclick: () => { filter = key; render(); } }, `${label} (${n})`);
  }));

  const focused = document.activeElement?.closest?.(".order")?.dataset.id;
  const rows = visible();
  $("#list").replaceChildren(...(rows.length ? rows.map(orderCard)
    : [h("p", { class: "empty" }, orders.size ? "Nenhum pedido neste filtro." : "Nenhum pedido ainda. Eles aparecem aqui sozinhos.")]));
  if (focused) $("#list").querySelector(`[data-id="${focused}"] .order-open`)?.focus({ preventScroll: true });

  // Só redesenha o detalhe quando ele muda, para não perder a posição da leitura.
  const order = orders.get(selected);
  const key = JSON.stringify([order ?? null, Object.keys(recipes).length]);
  const busy = $("#detail").querySelector(".statuses button:disabled:not([aria-pressed=true])");
  if (key !== detailKey || busy) { $("#detail").replaceChildren(...detailView(order)); detailKey = key; }
  $("#panel").classList.toggle("has-open", Boolean(order));
}

// ------------------------------------------------------------------- login
function say(el, message, ok = false) {
  el.textContent = message;
  el.hidden = !message;
  el.classList.toggle("error", !ok);
}

async function enter() {
  const { data: isAdmin, error } = await db.rpc("is_admin");
  if (error) throw error;
  if (isAdmin) { start(); return; }
  await db.auth.signOut();
  $("#login").hidden = false;
  say($("#login-error"), "Este usuário não é administrador. Rode o arquivo supabase/admin.sql.");
}

$("#login-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!db) return;
  const button = e.submitter ?? e.target.querySelector("button");
  const user = $("#user").value.trim().toLowerCase();
  say($("#login-error"), "");
  button.disabled = true;
  try {
    const { error } = await db.auth.signInWithPassword({
      email: Object.hasOwn(ADMIN_USERS, user) ? ADMIN_USERS[user] : user, password: $("#pass").value,
    });
    if (error?.code === "invalid_credentials" || error?.code === "validation_failed") say($("#login-error"), "Usuário ou senha incorretos.");
    else if (error) throw error;
    else { $("#pass").value = ""; await enter(); }
  } catch (err) {
    console.error(err);
    say($("#login-error"), "Não foi possível entrar agora. Confira a internet e tente de novo.");
  } finally { button.disabled = false; }
});
$("#logout").addEventListener("click", () => db.auth.signOut({ scope: "local" }));

$("#open-pass").addEventListener("click", () => { $("#pass-form").reset(); say($("#pass-msg"), ""); $("#pass-dialog").showModal(); });
$("#close-pass").addEventListener("click", () => $("#pass-dialog").close());
$("#pass-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const msg = $("#pass-msg");
  const password = $("#pass-new").value;
  if (password !== $("#pass-again").value) { say(msg, "As duas senhas novas não são iguais."); return; }
  const button = e.target.querySelector("[type=submit]");
  button.disabled = true;
  try {
    const { data: { user } } = await db.auth.getUser();
    const check = await db.auth.signInWithPassword({ email: user.email, password: $("#pass-old").value });
    if (check.error) { say(msg, "A senha atual não confere."); return; }
    const { error } = await db.auth.updateUser({ password, current_password: $("#pass-old").value });
    if (error) say(msg, error.code === "weak_password" ? "Senha fraca. Use pelo menos 6 caracteres e misture letras e números."
      : error.code === "same_password" ? "A nova senha precisa ser diferente da atual." : "A senha não foi alterada. Tente de novo.");
    else { e.target.reset(); say(msg, "Senha alterada.", true); }
  } catch (err) {
    console.error(err);
    say(msg, "A senha não foi alterada. Confira a internet e tente de novo.");
  } finally { button.disabled = false; }
});

if (!db) {
  $("#setup").hidden = false;
  $("#login").hidden = false;
} else {
  db.auth.onAuthStateChange((event) => { if (event === "SIGNED_OUT" && started) setTimeout(stop); });
  const { data } = await db.auth.getSession();
  if (data.session) {
    await enter().catch((err) => {
      console.error(err);
      $("#login").hidden = false;
      say($("#login-error"), "Não foi possível abrir o painel. Confira a internet e recarregue a página.");
    });
  } else $("#login").hidden = false;
}
