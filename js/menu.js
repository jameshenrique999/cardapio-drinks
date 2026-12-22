import { SUPABASE_URL, SUPABASE_KEY, configured } from "./config.js";
import { DRINKS } from "./drinks.js";
import { h, $ } from "./dom.js";

const MAX_QTY = 10;
const STORE = "cardapio-drinks:carrinho";
const NAME = "cardapio-drinks:nome";
let customer = loadName();
const cart = loadCart(); // { [drinkId]: { quantity, notes } }
let attempt = { payload: "", id: "" };
let sending = false;

function loadName() {
  try { return (localStorage.getItem(NAME) || "").trim().slice(0, 60); } catch { return ""; }
}
function loadCart() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORE)) || {};
    const clean = {};
    for (const { id } of DRINKS) {
      const quantity = Math.min(MAX_QTY, Math.trunc(Number(saved[id]?.quantity)) || 0);
      if (quantity > 0) clean[id] = { quantity, notes: String(saved[id].notes || "").slice(0, 200) };
    }
    return clean;
  } catch { return {}; }
}
function saveCart() {
  try { localStorage.setItem(STORE, JSON.stringify(cart)); } catch { /* navegação privada */ }
}

const chosen = () => DRINKS.filter((d) => cart[d.id]).map((d) => ({ ...d, ...cart[d.id] }));
const plural = (n) => `${n} ${n === 1 ? "drink" : "drinks"}`;

// ---------------------------------------------------------------- cardápio
const cards = new Map();

function buildCard(drink, index) {
  const count = h("output", { class: "qty", "aria-live": "polite" });
  const add = h("button", { class: "btn btn-line", type: "button", onclick: () => change(drink.id, 1, true) }, "Adicionar");
  const more = h("button", { class: "step", type: "button", "aria-label": `Mais um ${drink.name}`, onclick: () => change(drink.id, 1) }, "+");
  const less = h("button", { class: "step", type: "button", "aria-label": `Menos um ${drink.name}`, onclick: () => change(drink.id, -1) }, "−");
  const notes = h("input", {
    maxlength: 200, autocomplete: "off", placeholder: "Ex.: pouco gelo",
    oninput: (e) => { if (cart[drink.id]) { cart[drink.id].notes = e.target.value; saveCart(); } },
  });
  const picked = h("div", { class: "picked" },
    h("div", { class: "stepper" }, less, count, more),
    h("label", { class: "field" }, "Observação", notes));
  const el = h("article", { class: "card" },
    h("img", { src: `img/${drink.id}.jpg`, alt: "", width: 960, height: 1200, loading: index ? "lazy" : "eager" }),
    h("div", { class: "card-body" },
      h("h2", {}, drink.name),
      h("p", { class: "tagline" }, drink.tagline),
      h("ul", { class: "ingredients", "aria-label": "Ingredientes" }, drink.ingredients.map((i) => h("li", {}, i))),
      add, picked));
  cards.set(drink.id, { el, add, picked, count, more, notes });
  return el;
}

function change(id, delta, focus) {
  const quantity = Math.min(MAX_QTY, (cart[id]?.quantity || 0) + delta);
  if (quantity <= 0) delete cart[id];
  else cart[id] = { quantity, notes: cart[id]?.notes || "" };
  saveCart();
  render();
  const card = cards.get(id);
  if (focus) card.more.focus({ preventScroll: true });
  else if (!cart[id]) card.add.focus({ preventScroll: true });
}

function render() {
  for (const [id, c] of cards) {
    const item = cart[id];
    c.el.classList.toggle("is-picked", Boolean(item));
    c.add.hidden = Boolean(item);
    c.picked.hidden = !item;
    c.count.textContent = item?.quantity || "";
    c.more.disabled = item?.quantity >= MAX_QTY;
    if (c.notes.value !== (item?.notes || "")) c.notes.value = item?.notes || "";
  }
  const total = chosen().reduce((sum, d) => sum + d.quantity, 0);
  $("#bar").hidden = total === 0;
  $("#bar-count").textContent = plural(total);
}

const summaryRows = (items) => items.map((d) =>
  h("li", {}, h("span", { class: "summary-qty" }, `${d.quantity}×`),
    h("div", {}, h("strong", {}, d.name), d.notes.trim() && h("p", {}, d.notes.trim()))));

// -------------------------------------------------------------------- nome
function showName() {
  document.querySelectorAll("[data-name]").forEach((el) => { el.textContent = customer; });
  $("#hello").hidden = !customer;
}
function askName() {
  $("#name").value = customer;
  $("#name-error").hidden = true;
  if (!$("#welcome").open) $("#welcome").showModal();
}
$("#welcome-form").addEventListener("submit", (e) => {
  e.preventDefault();
  const name = $("#name").value.trim().replace(/\s+/g, " ");
  $("#name-error").hidden = Boolean(name);
  if (!name) { $("#name").focus(); return; }
  customer = name;
  try { localStorage.setItem(NAME, name); } catch { /* navegação privada: vale até fechar a página */ }
  showName();
  $("#welcome").close();
});
// Sem nome não dá para dispensar a pergunta; ao trocar, dá para desistir.
$("#welcome").addEventListener("cancel", (e) => { if (!customer) e.preventDefault(); });
document.querySelectorAll("[data-rename]").forEach((b) => b.addEventListener("click", () => { if (!sending) askName(); }));

// ------------------------------------------------------------------ pedido
function showError(message) {
  $("#order-error").textContent = message;
  $("#order-error").hidden = !message;
}

function clearCart() {
  for (const key of Object.keys(cart)) delete cart[key];
  attempt = { payload: "", id: "" };
  saveCart();
  render();
}
// Cancela antes do envio: esvazia o pedido e volta ao cardápio.
$("#discard").addEventListener("click", () => {
  if (sending) return;
  clearCart();
  $("#order").close();
  scrollTo({ top: 0 });
});

$("#open-order").addEventListener("click", () => {
  $("#summary").replaceChildren(...summaryRows(chosen()));
  showError("");
  $("#order").showModal();
});
$("#close-order").addEventListener("click", () => { if (!sending) $("#order").close(); });
$("#order").addEventListener("cancel", (e) => { if (sending) e.preventDefault(); });

function uuid() {
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 15) | 64;
  b[8] = (b[8] & 63) | 128;
  const s = [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
  return `${s.slice(0, 8)}-${s.slice(8, 12)}-${s.slice(12, 16)}-${s.slice(16, 20)}-${s.slice(20)}`;
}

async function sendOrder(name, items) {
  const payload = JSON.stringify([name, items]);
  // Mesmo conteúdo = mesmo identificador: tentar de novo não duplica o pedido.
  if (attempt.payload !== payload) attempt = { payload, id: uuid() };

  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), 15000);
  try {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/create_order`, {
      method: "POST",
      headers: { apikey: SUPABASE_KEY, "Content-Type": "application/json" },
      body: JSON.stringify({ p_request_id: attempt.id, p_customer_name: name, p_items: items }),
      signal: abort.signal,
    });
    const body = await res.json().catch(() => null);
    if (res.ok && body) return body;
    // 22023 é o código das nossas validações, com mensagem já escrita para o cliente.
    throw Object.assign(new Error(body?.message), { friendly: body?.code === "22023" });
  } finally { clearTimeout(timer); }
}

$("#order-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  if (sending) return;
  const name = customer;
  if (!name) { askName(); return; }
  if (!configured) { showError("O cardápio ainda não está recebendo pedidos."); return; }

  const items = chosen();
  sending = true;
  showError("");
  $("#send").disabled = $("#discard").disabled = true;
  $("#send").textContent = "Enviando…";
  try {
    const id = await sendOrder(name, items.map((d) => ({ drink_id: d.id, quantity: d.quantity, notes: d.notes.trim() })));
    $("#done-id").textContent = id;
    $("#done-text").textContent = `${name}, seu pedido já chegou ao bar.`;
    $("#done-items").replaceChildren(...summaryRows(items));
    clearCart();
    $("#order").close();
    $("#done").showModal();
  } catch (err) {
    console.error(err);
    showError(err.friendly ? err.message : "Não conseguimos enviar. Confira a internet e toque em Enviar de novo; o pedido não será duplicado.");
  } finally {
    sending = false;
    $("#send").disabled = $("#discard").disabled = false;
    $("#send").textContent = "Enviar pedido";
  }
});
$("#again").addEventListener("click", () => { $("#done").close(); scrollTo({ top: 0 }); });

$("#setup").hidden = configured;
$("#menu").append(...DRINKS.map(buildCard));
render();
showName();
if (!customer) askName();
