import { startTurntable } from "./bike.js?v=2";
import { loadReport } from "./data.js?v=2";
import { money, number } from "./format.js?v=2";

const $ = (id) => document.getElementById(id);

// 11.13.2026, like a date stitched into a label.
const stamp = (date, withYear = true) => {
  const pad = (n) => String(n).padStart(2, "0");
  const md = `${pad(date.getMonth() + 1)}.${pad(date.getDate())}`;
  return withYear ? `${md}.${date.getFullYear()}` : md;
};

const percent = (value) => `${number(value, value < 10 ? 2 : 1)}%`;

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function renderTotal({ summary }) {
  const cost = summary.bike_cost;
  const paid = Math.min(Math.max(summary.paid_off_pct ?? 0, 0), 100);
  const remaining = Math.max(summary.remaining, 0);

  $("total-saved").textContent = money(summary.total_saved);
  $("bar-fill").style.width = `${paid}%`;
  const bar = $("bar");
  bar.setAttribute("aria-valuemax", cost);
  bar.setAttribute("aria-valuenow", Math.min(summary.total_saved, cost));
  bar.setAttribute("aria-valuetext", `${money(summary.total_saved)} of ${money(cost, 0)}, ${percent(paid)}`);

  $("scale-mid").textContent = money(cost / 2, 0);
  $("scale-max").textContent = money(cost, 0);
  $("legend-saved").textContent = `${money(summary.total_saved)} · ${percent(paid)}`;
  if (remaining > 0) {
    $("legend-to-go").textContent = money(remaining);
  } else {
    $("legend-to-go-label").textContent = "Paid off";
    $("legend-to-go").textContent = "";
  }
  $("legend-tick").textContent = `Tick = 10% · ${money(cost / 10, 0)}`;
}

function renderMeta({ rides, updated }) {
  const latest = rides[rides.length - 1];
  const lines = [el("p", null, "Synced from Strava")];
  const first = el("p");
  first.append(el("strong", null, `Updated ${stamp(updated)}`));
  lines.unshift(first);
  if (latest) {
    lines.push(el("p", null, `${number(latest.mpg)} mpg truck · ${money(latest.wear_per_mile)}/mi wear`));
  }
  $("meta").replaceChildren(...lines);
}

function stat(label, value, note) {
  const box = el("div", "stat");
  box.append(el("p", "stat-label vertical", label));
  const body = el("div", "stat-body");
  body.append(el("p", "stat-value", value), el("p", "stat-note", note));
  box.append(body);
  return box;
}

function renderStats({ summary, counted }) {
  const since = counted.length ? `since ${stamp(counted[0].when, false)}` : "none yet";
  $("stats").replaceChildren(
    stat("CO₂ avoided", number(summary.co2_saved_lbs, 1), `lb · ${number(summary.co2_saved_kg, 1)} kg`),
    stat("Rides", number(summary.rides), since),
    stat("Miles", number(summary.miles, 2), "not driven")
  );
}

function renderTag({ summary, counted, gas_price: gas }) {
  const cost = summary.bike_cost;
  const lines = el("div", "tag-lines");
  const paidOff = summary.remaining <= 0;
  lines.append(
    el("p", null, counted.length ? `Est. ${stamp(counted[0].when)}` : "Est. —"),
    el("p", null, paidOff ? "Paid off" : `${percent(summary.paid_off_pct)} paid off`),
    el("p", null, paidOff ? "Nothing to go" : `${money(summary.remaining)} to go`),
    el("p", null, `${money(cost, 0)} bike`),
    el("p", null, `Gas ${money(gas.dollars_per_gallon)} / gal`)
  );

  // 100 squares, each 1% of the bike; partly filled squares fill from the bottom.
  const perCell = cost / 100;
  const grid = el("div", "cells");
  grid.setAttribute("role", "img");
  grid.setAttribute(
    "aria-label",
    `Payoff grid: 100 squares of ${money(perCell, 0)} each, ${number(summary.total_saved / perCell, 2)} filled`
  );
  for (let i = 0; i < 100; i++) {
    const fill = Math.max(0, Math.min(1, summary.total_saved / perCell - i));
    const cell = el("div", "cell");
    if (fill > 0) {
      const thread = el("i");
      thread.style.height = `${fill * 100}%`;
      cell.append(thread);
    }
    grid.append(cell);
  }
  const key = el("div");
  key.append(grid, el("p", "cells-note", `1 ▪ = ${money(perCell, 0)}`));

  $("tag").replaceChildren(lines, key);
  $("tag").hidden = false;
}

async function main() {
  startTurntable($("bike"));

  let report;
  try {
    report = await loadReport();
  } catch (error) {
    $("status").textContent = `Couldn't load the ride data. ${error.message}`;
    return;
  }
  $("status").hidden = true;

  renderTotal(report);
  renderMeta(report);
  renderStats(report);
  renderTag(report);
}

main();
