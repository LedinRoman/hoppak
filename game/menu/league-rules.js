import { textNode } from "./panel-ui.js";

export function showLeagueRules(container, ui, rules, cityRequirement) {
  const body = document.createDocumentFragment();
  body.append(
    textNode("p", ui.sentence(cityRequirement)),
    textNode("p", ui.text("league.rules_start", { n: ui.number(rules.tiers[0].minimum) })),
    textNode("p", ui.text("league.rules_cycle", { n: ui.number(rules.groupSize), days: ui.number(rules.cycleDays) })),
    textNode("p", ui.text("league.rules_zones")),
  );

  const tiers = table("", [
    ui.text("menu.leagues"), ui.text("league.rating_label"), ui.text("league.promote"), ui.text("league.demote"),
  ]);
  const places = (start, finish) => ui.number(start) + "–" + ui.number(finish);
  for (const tier of rules.tiers) {
    tiers.body.append(row([
      ui.text("league." + tier.id),
      ui.number(tier.minimum),
      tier.promotionPlaces ? places(1, tier.promotionPlaces) : "—",
      tier.demotionPlaces ? places(rules.groupSize - tier.demotionPlaces + 1, rules.groupSize) : "—",
    ], true));
  }
  const points = table(ui.text("league.match_points"), rules.matchPoints.map((_, index) => ui.number(index + 1)));
  points.body.append(row(rules.matchPoints.map(delta => (delta > 0 ? "+" : "−") + ui.number(Math.abs(delta)))));
  body.append(tiers.element, points.element, textNode("p", ui.text("league.rules_maps")));
  container.replaceChildren(body);
}

function table(caption, headings) {
  const element = document.createElement("table");
  element.className = "league-rules-table";
  if (caption) element.append(textNode("caption", caption));
  const header = element.createTHead().insertRow();
  for (const heading of headings) {
    const cell = textNode("th", heading);
    cell.scope = "col";
    header.append(cell);
  }
  return { element, body: element.createTBody() };
}

function row(values, label = false) {
  const element = document.createElement("tr");
  for (const [index, value] of values.entries()) {
    const cell = textNode(label && index === 0 ? "th" : "td", value);
    if (cell.tagName === "TH") cell.scope = "row";
    element.append(cell);
  }
  return element;
}
