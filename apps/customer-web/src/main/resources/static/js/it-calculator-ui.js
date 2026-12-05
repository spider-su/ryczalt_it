(() => {
  "use strict";
  const api = globalThis.ITCalculator;
  const form = document.getElementById("it-form");
  if (!api || !form) return;

  const by = (id) => document.getElementById(id);
  const keys = Object.keys(api.DEFAULT).filter((key) => key !== "v" && key !== "leaveByMonth");
  const fields = Object.fromEntries(keys.map((key) => [key, form.elements.namedItem(key)]));
  const rateInputs = Object.fromEntries([...form.querySelectorAll("[data-rate-unit]")].map((field) => [field.dataset.rateUnit, field]));
  const monthLeaveFields = [...form.querySelectorAll("[data-month-leave]")];
  const fmt = (cents) => new Intl.NumberFormat("pl-PL", {
    style: "currency", currency: "PLN", maximumFractionDigits: 2,
  }).format(Number(cents) / 100);
  const fmtRate = (cents) => `${cents / 100n},${String(cents % 100n).padStart(2, "0")}`;

  const read = () => {
    const scenario = {
      v: 1,
      ...Object.fromEntries(keys.map((key) => [
        key,
        typeof api.DEFAULT[key] === "boolean"
          ? fields[key].checked
          : typeof api.DEFAULT[key] === "number"
            ? Number(fields[key].value)
            : fields[key].value,
      ])),
    };
    scenario.leaveByMonth = scenario.leaveAllocation === "monthly"
      ? monthLeaveFields.map((field) => field.value === "" ? Number.NaN : Number(field.value))
      : null;
    return scenario;
  };

  const apply = (scenario) => {
    keys.forEach((key) => {
      if (typeof scenario[key] === "boolean") fields[key].checked = scenario[key];
      else fields[key].value = scenario[key];
    });
    monthLeaveFields.forEach((field, index) => {
      field.value = scenario.leaveByMonth?.[index] ?? "";
    });
  };

  function seedMonthlyLeave() {
    const scenario = read();
    const days = api.calendarDays(scenario.calendar, scenario.days);
    let elapsed = 0;
    let previous = 0;
    days.forEach((day, index) => {
      elapsed += day;
      const cumulative = Math.round(elapsed * scenario.leave / scenario.days);
      monthLeaveFields[index].value = String(cumulative - previous);
      previous = cumulative;
    });
  }

  function update() {
    const scenario = read();
    const equivalents = api.equivalentRates(scenario);
    if (equivalents) {
      Object.entries(rateInputs).forEach(([unit, field]) => {
        if (unit === scenario.unit) {
          if (document.activeElement !== field) field.value = scenario.rate;
        } else field.value = fmtRate(equivalents[unit]);
      });
    }
    if (scenario.calendar !== "custom") {
      scenario.days = api.calendarDays(scenario.calendar).reduce((sum, day) => sum + day, 0);
      fields.days.value = String(scenario.days);
    }
    fields.days.disabled = scenario.calendar !== "custom";
    by("it-leave-monthly").hidden = scenario.leaveAllocation !== "monthly";

    const result = api.calculate(scenario);
    by("it-month-section").hidden = !result;
    by("it-error").hidden = !!result;
    by("it-values").hidden = !result;
    if (!result) return;

    const { b2b, employment } = result;
    by("it-b2b-month").textContent = fmt(b2b.net / 12n);
    by("it-uop-month").textContent = fmt(employment.net / 12n);
    by("it-b2b-year").textContent = `${fmt(b2b.net)} / rok`;
    by("it-uop-year").textContent = `${fmt(employment.net)} / rok`;
    by("it-difference").textContent = fmt(result.difference);

    const maximum = Math.max(1, Number(b2b.net), Number(employment.net));
    by("it-b2b-bar").style.width = `${Math.max(0, Number(b2b.net) / maximum * 100)}%`;
    by("it-uop-bar").style.width = `${Math.max(0, Number(employment.net) / maximum * 100)}%`;

    const rows = [
      ["Przychód / brutto", b2b.revenue, employment.annual],
      ["Koszty działalności", b2b.cost, 0n],
      ["Składki społeczne i fundusze", b2b.social + b2b.fund, employment.social],
      ["Zdrowotna", b2b.health, employment.health],
      ["PIT", b2b.tax, employment.tax],
      ["Na rękę", b2b.net, employment.net],
      ["Budżet firmy (bez VAT)", b2b.revenue, employment.employer],
    ];
    const table = by("it-breakdown");
    table.replaceChildren();
    rows.forEach((row) => {
      const tr = document.createElement("tr");
      row.forEach((value) => {
        const cell = document.createElement("td");
        cell.textContent = typeof value === "bigint" ? fmt(value) : value;
        tr.append(cell);
      });
      table.append(tr);
    });

    const monthTable = by("it-months");
    monthTable.replaceChildren();
    const monthRows = b2b.months.map((month, index) => [
      new Intl.DateTimeFormat("pl-PL", { month: "long", timeZone: "UTC" })
        .format(new Date(Date.UTC(2026, index, 1))),
      month.days, month.leave, month.work, month.revenue,
      month.social + month.fund + month.health, month.tax, month.net,
      employment.months[index].tax, employment.months[index].net,
    ]);
    monthRows.push([
      "Razem", scenario.days, scenario.leave, scenario.days - scenario.leave,
      b2b.revenue, b2b.social + b2b.fund + b2b.health, b2b.tax, b2b.net,
      employment.tax, employment.net,
    ]);
    monthRows.forEach((row) => {
      const tr = document.createElement("tr");
      row.forEach((value) => {
        const cell = document.createElement("td");
        cell.textContent = typeof value === "bigint" ? fmt(value) : value;
        tr.append(cell);
      });
      monthTable.append(tr);
    });

    by("it-health").textContent = `Zdrowotna B2B wg końcowego progu: ${fmt(b2b.health / 12n)} / mies. Różnica względem zaliczek wg przyjętego progu: ${fmt(b2b.healthAdjustment)}.`;
  }

  function restore() {
    if (location.hash.startsWith("#it-v1=")) {
      const saved = api.decode(location.hash);
      if (!saved) {
        by("it-error").hidden = false;
        by("it-values").hidden = true;
        by("it-month-section").hidden = true;
        return;
      }
      apply(saved);
    }
    update();
  }

  form.addEventListener("input", (event) => {
    const unit = event.target.dataset.rateUnit;
    if (unit) {
      fields.unit.value = unit;
      fields.rate.value = event.target.value;
    }
    update();
  });
  form.addEventListener("change", (event) => {
    if (event.target === fields.leaveAllocation && fields.leaveAllocation.value === "monthly") {
      seedMonthlyLeave();
      update();
    }
  });
  form.addEventListener("submit", (event) => event.preventDefault());
  by("it-share").addEventListener("click", async () => {
    const scenario = api.validate(read());
    if (!scenario) return;
    const url = new URL(location.href);
    url.hash = api.encode(scenario);
    try {
      await navigator.clipboard.writeText(url.href);
      by("it-share-status").textContent = "Skopiowano link.";
    } catch {
      by("it-share-status").textContent = url.href;
    }
  });
  window.addEventListener("hashchange", restore);
  restore();
})();
