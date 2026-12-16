import React, { useEffect, useMemo, useState } from "react";
import { db, configured } from "./lib/db";
import {
  Wine, ClipboardList, Tags, IndianRupee, ChartNoAxesColumn, History,
  PieChart, Printer, LogOut, Plus, Save, Search, ShieldCheck,
  CalendarDays, RefreshCw, Pencil, Trash2
} from "lucide-react";

const CATS = [
  "Brandy",
  "Whisky",
  "Rum",
  "Vodka",
  "Gin",
  "Beer",
  "Breezer",
  "Wine",
  "Water & Cool Drinks"
];

const VOLS = [
  ["2_litre", "2 Litre", 2000],
  ["1_litre", "1 Litre", 1000],
  ["650ml", "650 ml", 650],
  ["full", "Full (750 ml)", 750],
  ["500ml", "500 ml", 500],
  ["half", "Half (375 ml)", 375],
  ["quarter", "Quarter (180 ml)", 180],
  ["250ml", "250 ml", 250],
  ["90ml", "90 ml", 90],
  ["60ml", "60 ml", 60],
  ["330ml", "330 ml", 330]
];
const DEFAULT_VOLS = ["full", "half", "quarter"];
const today = () => new Date().toLocaleDateString("en-CA");
const cash = n => "₹" + Number(n || 0).toLocaleString("en-IN");

export default function App() {
  const [session, S] = useState(null);
  const [profile, P] = useState(null);
  const [page, G] = useState("stock");
  const [cat, C] = useState("Brandy");
  const [brands, B] = useState([]);
  const [brandVolumes, BV] = useState({});
  const [prices, R] = useState({});
  const [date, D] = useState(today());
  const [lines, L] = useState({});
  const [msg, M] = useState("");
  const [busy, Q] = useState(false);
  const [search, H] = useState("");
  const [email, E] = useState("");
  const [pass, W] = useState("");
  const [editBrand, EB] = useState(null);
  const [editPrice, EP] = useState(null);
  const [reports, RP] = useState([]);
  const [expenses, setExpenses] = useState([]);

  useEffect(() => {
    if (!db) return;
    db.auth.getSession().then(({ data }) => S(data.session));
    const { data: { subscription } } = db.auth.onAuthStateChange((_, s) => S(s));
    return () => subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (session?.user) {
      db.from("profiles").select("*").eq("id", session.user.id).single()
        .then(({ data, error }) => {
          P(data || null);
          if (error) M("No admin profile found. Ask the owner to grant admin access.");
        });
    } else {
      P(null);
    }
  }, [session]);

  useEffect(() => {
    if (profile?.role === "admin") loadMaster();
  }, [profile]);

 useEffect(() => {
  if (profile?.role === "admin" && page === "stock") {
    loadDay();
  }

  if (profile?.role === "admin" && page === "reports") {
    loadReports();
  }

  if (
    profile?.role === "admin" &&
    (page === "stock" || page === "expenses")
  ) {
    loadExpenses();
  }
}, [profile, page, date, cat, brands.length]);

  async function loadMaster() {
    Q(true);
    const [
      { data: b, error: brandError },
      { data: p, error: priceError },
      { data: bv, error: volumeError }
    ] = await Promise.all([
      db.from("brands").select("*").order("category").order("name"),
      db.from("brand_prices").select("*"),
      db.from("brand_volumes").select("*")
    ]);

    if (brandError || priceError || volumeError) {
      M(brandError?.message || priceError?.message || volumeError?.message);
      Q(false);
      return;
    }

    B(b || []);

    
      const priceMap = {};

      (p || []).forEach(x => {
        priceMap[x.brand_id] = {
          ...(priceMap[x.brand_id] || {}),
          [x.volume_key]: {
            selling: Number(x.rate || 0),
            original: Number(x.original_rate || 0)
          }
        };
      });

      R(priceMap);


    const volumeMap = {};
    (bv || []).forEach(x => {
      volumeMap[x.brand_id] = [...(volumeMap[x.brand_id] || []), x.volume_key];
    });
    BV(volumeMap);
    Q(false);
  }

  async function loadDay() {
    if (!brands.length) return;
  Q(true);

  try {
    // Get the selected day's entry
    const { data: entry, error: entryError } = await db
      .from("daily_entries")
      .select("id")
      .eq("entry_date", date)
      .maybeSingle();

    if (entryError) throw entryError;

    // Load existing records for the selected date
    let currentLines = [];

    if (entry) {
      const { data, error } = await db
        .from("daily_entry_lines")
        .select("*")
        .eq("entry_id", entry.id);

      if (error) throw error;

      currentLines = data || [];
    }

   
    // Find all previous daily entries, newest first
    const { data: previousEntries, error: previousError } = await db
      .from("daily_entries")
      .select("id, entry_date")
      .lt("entry_date", date)
      .order("entry_date", { ascending: false });

    if (previousError) throw previousError;

    // Build the required brand-volume keys
    const neededKeys = new Set(
      brands.flatMap(brand =>
        volumesFor(brand.id).map(volume =>
          brand.id + "_" + volume[0]
        )
      )
    );

    // Find the latest available CB for every brand and volume
    const previousCB = {};

    for (const previousEntry of previousEntries || []) {
      const { data: rows, error } = await db
        .from("daily_entry_lines")
        .select("brand_id, volume_key, closing_balance")
        .eq("entry_id", previousEntry.id);

      if (error) throw error;

     (rows || []).forEach(x => {
  const key = x.brand_id + "_" + x.volume_key;

  if (
    neededKeys.has(key) &&
    !Object.prototype.hasOwnProperty.call(previousCB, key) &&
    x.closing_balance !== null &&
    x.closing_balance !== undefined
  ) {
    previousCB[key] = x.closing_balance;
  }
});

      // Stop once every required brand-volume has a latest CB
      if (Object.keys(previousCB).length >= neededKeys.size) {
        break;
      }
    }

    // Preserve today's existing REC and CB values
    const m = {};

    currentLines.forEach(x => {
      const key = x.brand_id + "_" + x.volume_key;

      m[key] = {
        ob: x.opening_balance ?? 0,
        rec: x.received ?? 0,
        cb: x.closing_balance ?? "",
        original_rate: x.original_rate
      };
    });

    // Carry forward latest previous CB into today's OB
    Object.entries(previousCB).forEach(([key, cb]) => {
      if (!m[key]) {
        m[key] = {
          ob: cb,
          rec: 0,
          cb: ""
        };
      } else {
        m[key].ob = cb;
      }
    });

    L(m);


  } catch (error) {
    M("Unable to load daily stock: " + error.message);
  } finally {
    Q(false);
  }
}
const list = useMemo(
  () => brands
    .filter(x =>
      x.active &&
      x.category === cat &&
      x.name.toLowerCase().includes(search.toLowerCase())
    )
    .sort((a, b) =>
      (Number(a.display_order) || Infinity) -
        (Number(b.display_order) || Infinity) ||
      a.name.localeCompare(b.name)
    ),
  [brands, cat, search]
);

  function volumesFor(brandId) {
    const selected = brandVolumes[brandId];
    return VOLS.filter(v => (selected || DEFAULT_VOLS).includes(v[0]));
  }


function calc(b, v) {
  const key = b.id + "_" + v[0];
  const x = {
  ob: 0,
  rec: 0,
  cb: "",
  ...lines[key]
};

  const total = Number(x.ob) + Number(x.rec);
  const cb = x.cb === "" || x.cb == null
  ? 0
  : Math.min(Number(x.cb), total);
  const sold = total - cb;

  const brandPrice = prices[b.id]?.[v[0]] || {};

  // Keep the daily saved Original Price if available.
  const rate = Number(brandPrice.selling || 0);

 const savedOriginalRate = Number(x.original_rate) || 0;
const masterOriginalRate = Number(brandPrice.original) || 0;

const originalRate =
  savedOriginalRate > 0
    ? savedOriginalRate
    : masterOriginalRate;

const amount = sold * rate;
const invoiceValue = cb * originalRate;

  return {
    key,
    x,
    total,
    cb,
    sold,
    rate,
    originalRate,
    amount,
    invoiceValue
  };
}


function downloadDailyPdf() {
  const rows = brands
    .filter(brand => brand.active)
    .flatMap(brand =>
      volumesFor(brand.id).map(volume => {
        const result = calc(brand, volume);

        return `
          <tr>
            <td>${brand.name}</td>
            <td>${volume[1]}</td>
            <td>${result.x.ob}</td>
            <td>${result.x.rec}</td>
            <td>${result.total}</td>
            <td>${result.x.cb === "" || result.x.cb == null ? "" : result.cb}</td>
            <td>${result.sold}</td>
            <td>₹${result.rate}</td>
            <td>₹${result.amount}</td>
            <td>₹${result.invoiceValue}</td>
          </tr>
        `;
      })
    ).join("");

  const totalSold = brands
    .filter(b => b.active)
    .reduce((sum, b) =>
      sum + volumesFor(b.id).reduce(
        (s, v) => s + calc(b, v).sold, 0
      ), 0
    );

  const totalAmount = brands
    .filter(b => b.active)
    .reduce((sum, b) =>
      sum + volumesFor(b.id).reduce(
        (s, v) => s + calc(b, v).amount, 0
      ), 0
    );


  const totalInvoiceValue = brands
  .filter(b => b.active)
  .reduce((sum, b) =>
    sum + volumesFor(b.id).reduce(
      (s, v) => s + calc(b, v).invoiceValue,
      0
    ), 0
  );

  // Calculate expenses for the selected date
  const totalExpenseAmount = expenses.reduce(
    (sum, item) => sum + (Number(item.amount) || 0),
    0
  );

  // Calculate net sales
  const netSalesAmount = totalAmount - totalExpenseAmount;

  // Format currency
  const formatRupees = amount =>
    "₹" + Number(amount || 0).toLocaleString("en-IN");

  // Escape expense reasons for safe HTML output
  const escapeHtml = value =>
    String(value ?? "").replace(/[&<>"']/g, char => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;"
    })[char]);

  // Prepare expense rows
  const expenseRows = expenses
    .filter(x => x.reason.trim() !== "" || x.amount !== "")
    .map((item, index) => `
      <tr>
        <td>${index + 1}</td>
        <td>${escapeHtml(item.reason)}</td>
        <td>${formatRupees(item.amount)}</td>
      </tr>
    `).join("");

  const win = window.open("", "_blank");

  if (!win) {
    alert("Please allow pop-ups and try again.");
    return;
  }

  win.document.write(`
    <html>
    <head>
      <title>DAILY STATEMENT</title>

      <style>
        body {
          font-family: Arial, sans-serif;
          padding: 20px;
          color: #222;
        }

        h1, h2, p {
          text-align: center;
        }

        table {
          width: 100%;
          border-collapse: collapse;
          font-size: 9px;
          margin-top: 12px;
        }

        th, td {
          border: 1px solid black;
          padding: 7px;
          text-align: center;
        }

        th {
          background: #eee;
        }

        .totals {
          margin-top: 15px;
          font-weight: bold;
          font-size: 12px;
        }

        .expenses-section {
          margin-top: 30px;
          page-break-inside: avoid;
        }

        .expenses-section h2 {
          text-align: left;
          border-bottom: 2px solid black;
          padding-bottom: 8px;
        }

        .expense-summary {
          margin-top: 15px;
          width: 100%;
          font-size: 12px;
        }

        .expense-summary td {
          padding: 10px;
          text-align: right;
        }

        .expense-summary td:first-child {
          text-align: left;
        }

        .net-sales {
          font-size: 14px;
          font-weight: bold;
        }

        @page {
          size: A4 portrait;
          margin: 10mm;
        }
      </style>
    </head>

    <body>

      <h2>"Sri Lakshmi venkateswara swamy prasanna:"</h2>

      <h1>GARDEN COURT BAR & RESTAURANT</h1>

      <h2>DAILY STATEMENT</h2>

      <p>Date: ${date}</p>

      <table>
        <thead>
          <tr>
            <th>Brand</th>
            <th>Volume</th>
            <th>O.B.</th>
            <th>Rec.</th>
            <th>Total</th>
            <th>C.B.</th>
            <th>Sales</th>
            <th>Rate (₹)</th>
            <th>Rs. (₹)</th>
            <th>Invoice Value (₹)</th>
          </tr>
        </thead>

        <tbody>
          ${rows}
        </tbody>
      </table>

      <div class="totals">
        Total Bottles Sold: ${totalSold}<br/><br/>
        Total business amount : ${formatRupees(totalAmount)} 
        <br>
        Total Invoice amount : ${formatRupees(totalInvoiceValue)}
      </div>

      <div class="expenses-section">

        <h2>DAILY EXPENSES</h2>

        <table>
          <thead>
            <tr>
              <th>S.No.</th>
              <th>Expense Reason</th>
              <th>Amount (₹)</th>
            </tr>
          </thead>

          <tbody>
            ${expenseRows || `
              <tr>
                <td colspan="3">No expenses recorded for this date.</td>
              </tr>
            `}
          </tbody>
        </table>

        <table class="expense-summary">
          <tbody>
            <tr>
              <td>Total Expenses</td>
              <td>${formatRupees(totalExpenseAmount)}</td>
            </tr>

            <tr class="net-sales">
              <td>Final amount</td>
              <td>${formatRupees(netSalesAmount)}</td>
            </tr>
          </tbody>
        </table>

      </div>

    </body>
    </html>
  `);

  win.document.close();

  win.onload = () => {
    win.print();
  };
}

 function change(key, f, val) {
  L(old => ({
    ...old,
    [key]: {
      ob: 0,
      rec: 0,
      cb: "",
      ...old[key],
      [f]: val === "" ? "" : Math.max(0, Number(val) || 0)
    }
  }));
}

  async function saveDay() {

  // Check every C.B. field in the currently selected category.
  const missingCB = list.flatMap(b =>
    volumesFor(b.id)
      .filter(v => {
        const key = b.id + "_" + v[0];
        const cb = lines[key]?.cb;

        return cb === "" || cb === null || cb === undefined;
      })
      .map(v => ({
        brand: b.name,
        category: b.category,
        volume: v[1]
      }))
  );

  if (missingCB.length > 0) {
    const details = missingCB
      .map(x => `${x.category} - ${x.brand} - ${x.volume}`)
      .join("\n");

    M(
      `Please fill all C.B. fields before saving.\n\nMissing entries (${missingCB.length}):\n${details}`
    );

    alert(
      `C.B. is mandatory!\n\n${details}`
    );

    return;
  }

  Q(true);
    const { data: e, error } = await db.from("daily_entries")
      .upsert({ entry_date: date, created_by: session.user.id }, { onConflict: "entry_date" })
      .select("id").single();

    if (error) {
      M(error.message);
      Q(false);
      return;
    }

    // Upsert only currently selected sizes. Older lines for sizes that are
    // no longer selected remain in the database as historical records.
    const rows = list.flatMap(b => volumesFor(b.id).map(v => {
      const x = calc(b, v);
      return {
  entry_id: e.id,
  brand_id: b.id,
  volume_key: v[0],
  opening_balance: x.x.ob,
  received: x.x.rec,
  closing_balance: x.cb,
  rate: x.rate,
  original_rate: x.originalRate
};
    }));

    if (rows.length) {
      const { error: saveError } = await db.from("daily_entry_lines")
        .upsert(rows, { onConflict: "entry_id,brand_id,volume_key" });
      if (saveError) {
        M(saveError.message);
        Q(false);
        return;
      }
    }

    M("Daily entry saved. Existing records for other sizes were preserved.");
    Q(false);
  }

  async function saveBrand(form) {
    const selectedVolumes = form.selectedVolumes || DEFAULT_VOLS;
    const brandData = {
      name: form.name.trim(),
      category: form.category,
      active: form.active
    };

    let result;
    if (form.id) {
      result = await db.from("brands").update(brandData).eq("id", form.id).select("id").single();
    } else {
      result = await db.from("brands").insert(brandData).select("id").single();
    }

    if (result.error) {
      M(result.error.message);
      return;
    }

    const brandId = result.data.id;
    const volumeRows = selectedVolumes.map(volume_key => ({
      brand_id: brandId,
      volume_key
    }));

    const { error: volumeError } = await db.from("brand_volumes")
      .upsert(volumeRows, { onConflict: "brand_id,volume_key" });

    if (volumeError) {
      M("Brand saved, but bottle sizes could not be saved: " + volumeError.message);
      await loadMaster();
      return;
    }

    // Remove only the brand's current availability selections.
    // Price and daily history rows are deliberately not deleted.
    const { error: removeError } = await db.from("brand_volumes")
      .delete().eq("brand_id", brandId).not("volume_key", "in", `(${selectedVolumes.join(",")})`);

    if (removeError) {
      M("Brand and sizes saved, but old size selections could not be cleared: " + removeError.message);
      await loadMaster();
      return;
    }

    M("Brand and bottle sizes saved.");
    EB(null);
    await loadMaster();
  }

  async function updateDisplayOrder(id, value) {
  const order = Number(value);

  if (!Number.isInteger(order) || order < 1) {
    M("Please enter a valid order number starting from 1.");
    return;
  }

  Q(true);

  const { error } = await db
    .from("brands")
    .update({ display_order: order })
    .eq("id", id);

  if (error) {
    M(error.message);
    Q(false);
    return;
  }

  B(old =>
    old.map(b =>
      b.id === id ? { ...b, display_order: order } : b
    )
  );

  M("Display order saved successfully.");
  Q(false);
}


async function savePrices(id, values) {
  const rows = volumesFor(id).map(v => ({
    brand_id: id,
    volume_key: v[0],
    rate: Number(values[v[0]]?.selling) || 0,
    original_rate: Number(values[v[0]]?.original) || 0
  }));

  if (!rows.length) {
    M("Select at least one bottle size for this brand first.");
    return;
  }

  const { error } = await db.from("brand_prices")
    .upsert(rows, { onConflict: "brand_id,volume_key" });

  if (error) {
    M(error.message);
  } else {
    EP(null);
    M("Selling and Original Prices saved successfully.");
    await loadMaster();
  }
}


  async function deactivate(id) {
    if (!confirm("Deactivate this brand? Historical entries remain.")) return;
    const { error } = await db.from("brands").update({ active: false }).eq("id", id);
    M(error?.message || "Brand deactivated.");
    await loadMaster();
  }

async function loadExpenses() {
  const { data, error } = await db
    .from("daily_expenses")
    .select("*")
    .eq("entry_date", date)
    .order("created_at", { ascending: true });

  if (error) {
    M("Unable to load expenses: " + error.message);
    return;
  }

  setExpenses(data || []);
}

  async function loadReports() {
    const { data } = await db.from("daily_entries")
      .select("id,entry_date").order("entry_date", { ascending: false }).limit(60);
    const a = [];
    for (const e of data || []) {
      const { data: r } = await db.from("daily_entry_lines")
        .select("*").eq("entry_id", e.id);
      const rows = r || [];
      a.push({
        date: e.entry_date,
        sold: rows.reduce((s, x) => s + x.opening_balance + x.received - x.closing_balance, 0),
        amount: rows.reduce((s, x) =>
          s + (x.opening_balance + x.received - x.closing_balance) * x.rate, 0)
      });
    }
    RP(a);
  }


function addExpense() {
  setExpenses(old => [
    ...old,
    {
      id: null,
      reason: "",
      amount: ""
    }
  ]);
}

function updateExpense(index, field, value) {
  setExpenses(old =>
    old.map((item, i) =>
      i === index
        ? { ...item, [field]: value }
        : item
    )
  );
}

function removeExpense(index) {
  setExpenses(old =>
    old.filter((_, i) => i !== index)
  );
}

async function saveExpenses() {
  const validExpenses = expenses.filter(
    x => x.reason.trim() !== "" || x.amount !== ""
  );

  // Validate every expense
  const incomplete = validExpenses.some(
    x =>
      !x.reason.trim() ||
      x.amount === "" ||
      !Number.isFinite(Number(x.amount)) ||
      Number(x.amount) < 0
  );

  if (incomplete) {
    M("Please enter both a valid reason and amount for every expense.");
    return;
  }

  Q(true);

  try {
    // Get existing expenses for the selected date
    const { data: existing, error: fetchError } = await db
      .from("daily_expenses")
      .select("id")
      .eq("entry_date", date);

    if (fetchError) throw fetchError;

    const existingIds = (existing || []).map(x => x.id);

    // Keep IDs of expenses that already exist
    const keepIds = validExpenses
      .filter(x => x.id)
      .map(x => x.id);

    // Update existing expenses
    for (const item of validExpenses.filter(x => x.id)) {
      const { error } = await db
        .from("daily_expenses")
        .update({
          reason: item.reason.trim(),
          amount: Number(item.amount)
        })
        .eq("id", item.id)
        .eq("entry_date", date);

      if (error) throw error;
    }

    // Insert all newly added expenses
    const newExpenses = validExpenses
      .filter(x => !x.id)
      .map(x => ({
        entry_date: date,
        reason: x.reason.trim(),
        amount: Number(x.amount),
        created_by: session.user.id
      }));

    if (newExpenses.length > 0) {
      const { error } = await db
        .from("daily_expenses")
        .insert(newExpenses);

      if (error) throw error;
    }

    // Delete expenses removed by the user
    const removeIds = existingIds.filter(
      id => !keepIds.includes(id)
    );

    if (removeIds.length > 0) {
      const { error } = await db
        .from("daily_expenses")
        .delete()
        .in("id", removeIds);

      if (error) throw error;
    }

    // Reload saved expenses
    await loadExpenses();

    M("All expenses saved successfully.");

  } catch (error) {
    M("Unable to save expenses: " + error.message);
  } finally {
    Q(false);
  }
}

  async function login(e) {
    e.preventDefault();
    const { error } = await db.auth.signInWithPassword({ email, password: pass });
    if (error) M(error.message);
  }

  if (!configured) {
    return <Center title="Connect Supabase">
      Copy .env.example to .env, add your Supabase project URL and anon key, then follow README.md.
    </Center>;
  }

  if (!session) {
    return (
      <div className="login">
        <form onSubmit={login}>
          <Wine size={42} />
          <h1>GARDEN COURT</h1>
          <p>BAR & RESTAURANT</p>
          <h2>Admin Login</h2>
          <label>Email<input type="email" value={email} onChange={e => E(e.target.value)} required /></label>
          <label>Password<input type="password" value={pass} onChange={e => W(e.target.value)} required /></label>
          {msg && <p className="msg">{msg}</p>}
          <button className="primary">Sign in</button>
          <small>Approved administrator accounts only</small>
        </form>
      </div>
    );
  }

  if (!profile) return <Center title="Checking admin access">{msg || "Loading profile…"}</Center>;
  if (profile.role !== "admin") {
    return <Center title="Admin access required">
      This account is not an administrator. <button onClick={() => db.auth.signOut()}>Sign out</button>
    </Center>;
  }

  const nav = [
    ["stock", "Daily Stock Entry", ClipboardList],
    ["brands", "Brand Master", Tags],
    ["prices", "Price Master", IndianRupee],
    ["reports", "Reports", ChartNoAxesColumn],
    ["history", "Stock History", History],
    ["summary", "Sales Summary", PieChart],
    ["print", "Print Register", Printer]
  ];

const dailyAlcoholSales = brands
  .filter(b => b.active)
  .reduce(
    (sum, b) =>
      sum +
      volumesFor(b.id).reduce(
        (total, v) => total + calc(b, v).amount,
        0
      ),
    0
  );

const totalExpenses = expenses.reduce(
  (sum, x) => sum + (Number(x.amount) || 0),
  0
);

const netSales = dailyAlcoholSales - totalExpenses;

  return (
    <div className="shell">
      <header>
        <div className="logo"><Wine /> <span>GARDEN COURT<small>BAR & RESTAURANT</small></span></div>
        <div>
          <ShieldCheck /> RAJU BAR-1 <span>{profile.full_name || session.user.email}</span>
          <button onClick={() => db.auth.signOut()}><LogOut /></button>
        </div>
      </header>

      <aside>
        {nav.map(([id, name, Icon]) => (
          <button className={page === id ? "active" : ""} onClick={() => G(id)} key={id}>
            <Icon />{name}
          </button>
        ))}
      </aside>

      <main>
        {msg && <div className="notice">{msg}<button onClick={() => M("")}>×</button></div>}

        {page === "stock" && (
          <section>
            <div className="heading">
              <div><h1><ClipboardList /> Daily Stock Entry</h1><p>Opening balance, received stock and closing balance by brand and volume</p></div>
              <label><CalendarDays /><input type="date" value={date} onChange={e => D(e.target.value)} /></label>
            </div>
            <div className="tabs">
              {CATS.map(x => <button className={cat === x ? "sel" : ""} onClick={() => C(x)} key={x}>{x}</button>)}
            </div>
            <div className="tools">
              <label><Search /><input placeholder="Search brand" value={search} onChange={e => H(e.target.value)} /></label>
              <button className="secondary" onClick={loadDay}><RefreshCw /> Reload</button>
            </div>
            <div className="table">
              <table className="daily-entry-table">
                <thead><tr>
                  <th>Brand</th><th>Volume</th><th>O.B.</th><th>Rec. <span className="required-star">*</span></th><th>Total</th>
                  <th>C.B. <span className="required-star">*</span></th><th>Sales</th><th>Rate (₹)</th><th>Rs. (₹)</th><th>Invoice Value (₹)</th>
                </tr></thead>
                <tbody>
                  {list.map(b => {
                    const available = volumesFor(b.id);
                    return available.map((v, i) => {
                      const x = calc(b, v);
                      return (
                        <tr key={x.key}>
                          {i === 0 && <td rowSpan={available.length} className="brand">{b.name}</td>}
                          <td>{v[1]} ({v[2]} ml)</td>
                          <td><Num value={x.x.ob} change={n => change(x.key, "ob", n)} /></td>
                          <td>
                            <Num
                            value={x.x.rec}
                            change={n => change(x.key, "rec", n)}
                            required
                            className="rec-input"
                          />
                          </td>
                          <td className="calc">{x.total}</td>
                          <td>
                            <Num
                              value={x.x.cb}
                              change={n => change(x.key, "cb", n)}
                              max={x.total}
                              required
                            />
                          </td>
                          <td className="calc">{x.sold}</td>
                          <td>{cash(x.rate)}</td>
                          <td className="amount">{cash(x.amount)}</td>
                          <td className="amount">
                            {cash(x.invoiceValue)}
                          </td>
                        </tr>
                      );
                    });
                  })}
                </tbody>
              </table>
            </div>
            <div className="actions">
  <button
    className="secondary"
    onClick={() => G("expenses")}
  >
    <IndianRupee /> Daily Expenses
  </button>
</div>
            <div className="totals">
              <Stat label="Total stock" value={list.reduce((s, b) => s + volumesFor(b.id).reduce((t, v) => t + calc(b, v).total, 0), 0)} />
              <Stat label="Bottles sold" value={list.reduce((s, b) => s + volumesFor(b.id).reduce((t, v) => t + calc(b, v).sold, 0), 0)} />
              <Stat label="Sales amount" value={cash(list.reduce((s, b) => s + volumesFor(b.id).reduce((t, v) => t + calc(b, v).amount, 0), 0))} />
            </div>
            <div className="totals">
  

  
</div>
            <div className="actions">
  

  <button className="secondary" onClick={downloadDailyPdf}>
    <Printer /> Download PDF
  </button>

  <button className="primary" disabled={busy} onClick={saveDay}>
    <Save />{busy ? "Saving…" : "Save daily entry"}
  </button>
  </div>
  </section>
        )}

{page === "expenses" && (
  <section>
    <div className="heading">
      <div>
        <h1>
          <IndianRupee /> Daily Expenses
        </h1>
        <p>
          Record and manage daily business expenses
        </p>
      </div>

      <label>
        <CalendarDays />
        <input
          type="date"
          value={date}
          onChange={e => D(e.target.value)}
        />
      </label>
    </div>

    <div className="tools">
      <h3>Expense Details</h3>

      <button
        className="primary"
        onClick={addExpense}
      >
        <Plus /> Add Expense
      </button>
    </div>

    <div className="table">
      <table className="expenses-table">
        <thead>
          <tr>
            <th>S.No.</th>
            <th>Reason for Spending</th>
            <th>Amount (₹)</th>
            <th>Action</th>
          </tr>
        </thead>

        <tbody>
          {expenses.map((item, index) => (
            <tr key={item.id || `new-${index}`}>
              <td>{index + 1}</td>

              <td>
                <input
                  type="text"
                  placeholder="Enter reason"
                  value={item.reason}
                  onChange={e =>
                    updateExpense(
                      index,
                      "reason",
                      e.target.value
                    )
                  }
                />
              </td>

              <td>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  placeholder="Enter amount"
                  value={item.amount}
                  onChange={e =>
                    updateExpense(
                      index,
                      "amount",
                      e.target.value
                    )
                  }
                />
              </td>

              <td>
                <button
                  className="small danger"
                  onClick={() => removeExpense(index)}
                >
                  <Trash2 /> Delete
                </button>
              </td>
            </tr>
          ))}

          {expenses.length === 0 && (
            <tr>
              <td colSpan="4" style={{ textAlign: "center" }}>
                No expenses added for this date.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>

    <div className="totals">
      <Stat
        label="Total Expenses"
        value={cash(totalExpenses)}
      />

     

      <Stat
        label="Net Sales"
        value={cash(netSales)}
      />
    </div>

    <div className="actions">
      <button
        className="secondary"
        onClick={() => G("stock")}
      >
        Back to Daily Entry
      </button>

      <button
        className="primary"
        disabled={busy}
        onClick={saveExpenses}
      >
        <Save />
        {busy ? "Saving..." : "Save Expenses"}
      </button>
    </div>
  </section>
)}

        {page === "brands" && (
          <section>
            <div className="heading">
              <div><h1><Tags /> Brand Master</h1><p>Add and manage brands, categories and bottle sizes</p></div>
              <button className="primary" onClick={() => EB({
                name: "", category: "Brandy", active: true, selectedVolumes: [...DEFAULT_VOLS]
              })}><Plus /> Add brand</button>
            </div>
            <div className="tools">
              <label><Search /><input placeholder="Search brand" value={search} onChange={e => H(e.target.value)} /></label>
            </div>
            <div className="table">
              <table>
                <thead>
  <tr>
    <th>Brand</th>
    <th>Category</th>
    <th>Display Order</th>
    <th>Available sizes</th>
    <th>Status</th>
    <th>Actions</th>
  </tr>
</thead>
                <tbody>
                 {brands.filter(b =>
  b.active && b.name.toLowerCase().includes(search.toLowerCase())
).map(b => (
                    <tr key={b.id}>
                      <td>{b.name}</td>
<td>{b.category}</td>

<td>
  <input
    type="number"
    min="1"
    step="1"
    placeholder="Enter number"
    defaultValue={b.display_order || ""}
    key={b.id + "_" + b.display_order}
    style={{ width: "90px" }}
    onBlur={e => {
      if (String(e.target.value) !== String(b.display_order || "")) {
        updateDisplayOrder(b.id, e.target.value);
      }
    }}
  />
</td>

<td>{volumesFor(b.id).map(v => v[1]).join(", ") || "No sizes selected"}</td>
                      <td>{b.active ? "Active" : "Inactive"}</td>
                      <td>
                        <button className="small" onClick={() => EB({
                          ...b, selectedVolumes: [...(brandVolumes[b.id] || DEFAULT_VOLS)]
                        })}><Pencil /> Edit</button>{" "}
                        <button className="small danger" onClick={() => deactivate(b.id)}><Trash2 /> Deactivate</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {page === "prices" && (
          <section>
            <div className="heading">
              <div><h1><IndianRupee /> Price Master</h1><p>Set separate rates for each brand and its available volumes</p></div>
            </div>
            <div className="table">
              <table>
                <thead><tr><th>Brand</th><th>Category</th><th>Available prices</th><th>Actions</th></tr></thead>
                <tbody>
                  {brands.filter(b => b.active).map(b => {
                    const available = volumesFor(b.id);
                    return (
                      <tr key={b.id}>
                        <td>{b.name}</td>
                        <td>{b.category}</td>
                        <td>
  {available.map(v => {
    const p = prices[b.id]?.[v[0]] || {};

    return (
      <div key={v[0]}>
        <strong>{v[1]}:</strong>
        Selling: {cash(p.selling)}
        {" | "}
        Original: {cash(p.original)}s
      </div>
    );
  })}
</td>
                        <td>
                          <button className="small" onClick={() => EP({
  brand: b,
  volumes: available,
  values: Object.fromEntries(
    available.map(v => [
      v[0],
      prices[b.id]?.[v[0]] || {
        selling: 0,
        original: 0
      }
    ])
  )
})}><Pencil /> Edit prices</button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {page === "reports" && (
          <section>
            <h1><ChartNoAxesColumn /> Reports</h1><p>Saved daily sales history</p>
            <div className="table">
              <table>
                <thead><tr><th>Date</th><th>Bottles sold</th><th>Sales amount</th></tr></thead>
                <tbody>{reports.map(r => <tr key={r.date}><td>{r.date}</td><td>{r.sold}</td><td>{cash(r.amount)}</td></tr>)}</tbody>
              </table>
            </div>
          </section>
        )}

        {page === "history" && (
          <section>
            <h1><History /> Stock History</h1>
            <p>Choose a date in Daily Stock Entry to view or update its saved stock register.</p>
            <button className="primary" onClick={() => G("stock")}>Open daily entry</button>
          </section>
        )}

        {page === "summary" && (
          <section>
            <h1><PieChart /> Sales Summary</h1><p>Open Reports to review saved daily totals.</p>
            <button className="primary" onClick={() => G("reports")}>View reports</button>
          </section>
        )}

        {page === "print" && (
          <section>
            <h1><Printer /> Print Register</h1>
            <p>Open the daily register and use the browser print command.</p>
            <button className="primary" onClick={() => window.print()}><Printer /> Print current view</button>
          </section>
        )}
      </main>

      {editBrand && <BrandDialog value={editBrand} close={() => EB(null)} save={saveBrand} />}
      {editPrice && <PriceDialog value={editPrice} close={() => EP(null)} save={savePrices} />}
    </div>
  );
}



function Num({ value, change, max, required = false, className = "" }) {
  const handleKeyDown = (e) => {
    const directions = {
      ArrowRight: [0, 1],
      ArrowLeft: [0, -1],
      ArrowDown: [1, 0],
      ArrowUp: [-1, 0]
    };

    const direction = directions[e.key];
    if (!direction) return;

    e.preventDefault();

    const current = e.currentTarget;
    const inputs = Array.from(
      document.querySelectorAll(".daily-entry-table input.num")
    );

    const index = inputs.indexOf(current);
    if (index === -1) return;

    const row = current.closest("tr");
    const column = Array.from(row.querySelectorAll("input.num"))
      .indexOf(current);

    const targetRow = row.parentElement.rows[
      Array.from(row.parentElement.rows).indexOf(row) + direction[0]
    ];

    if (direction[0] === 0) {
      inputs[index + direction[1]]?.focus();
    } else if (targetRow) {
      targetRow.querySelectorAll("input.num")[column]?.focus();
    }
  };

  return (
    <input
      className={`num ${className}`}
      type="text"
      inputMode="numeric"
      value={value ?? ""}
      required={required}
      onKeyDown={handleKeyDown}
      onChange={e => {
        const val = e.target.value;

        if (!/^\d*$/.test(val)) return;

        if (max !== undefined && val !== "" && Number(val) > Number(max)) {
          return;
        }

        change(val);
      }}
    />
  );
}


function Stat({ label, value }) {
  return <div><small>{label}</small><b>{value}</b></div>;
}

function Center({ title, children }) {
  return <div className="center"><ShieldCheck /><h2>{title}</h2><p>{children}</p></div>;
}

function BrandDialog({ value, close, save }) {
  const [f, F] = useState({
    ...value,
    selectedVolumes: value.selectedVolumes || [...DEFAULT_VOLS]
  });

  function toggleVolume(key, checked) {
    F(old => ({
      ...old,
      selectedVolumes: checked
        ? [...old.selectedVolumes, key]
        : old.selectedVolumes.filter(x => x !== key)
    }));
  }

  return (
    <div className="shade">
      <form className="modal" onSubmit={e => {
        e.preventDefault();
        if (!f.selectedVolumes.length) {
          alert("Please select at least one bottle size.");
          return;
        }
        save(f);
      }}>
        <h2>{value.id ? "Edit brand" : "Add brand"}</h2>
        <label>Brand name
          <input required value={f.name} onChange={e => F({ ...f, name: e.target.value })} />
        </label>
        <label>Category
          <select value={f.category} onChange={e => F({ ...f, category: e.target.value })}>
            {CATS.map(c => <option key={c} value={c}>{c}</option>)}
          </select>
        </label>
        <div className="volume-picker">
          <strong>Available bottle sizes</strong>
          <p>Select the sizes sold by this brand:</p>
          {VOLS.map(v => (
            <label className="check" key={v[0]}>
              <input
                type="checkbox"
                checked={f.selectedVolumes.includes(v[0])}
                onChange={e => toggleVolume(v[0], e.target.checked)}
              />
              {v[1]} ({v[2]} ml)
            </label>
          ))}
        </div>
        <label className="check">
          <input type="checkbox" checked={f.active} onChange={e => F({ ...f, active: e.target.checked })} />
          Active
        </label>
        <div className="actions">
          <button type="button" className="secondary" onClick={close}>Cancel</button>
          <button className="primary">Save brand</button>
        </div>
      </form>
    </div>
  );
}


function PriceDialog({ value, close, save }) {
  const [f, F] = useState(value.values);

  return (
    <div className="shade">
      <form className="modal" onSubmit={e => {
        e.preventDefault();
        save(value.brand.id, f);
      }}>
        <h2>Prices — {value.brand.name}</h2>

        {value.volumes.map(v => (
          <div key={v[0]} className="price-volume">
            <h3>{v[1]} ({v[2]} ml)</h3>

            <label>
              Selling Price (₹)
              <input
                type="number"
                min="0"
                step="0.01"
                required
                value={f[v[0]]?.selling ?? 0}
                onChange={e => F(old => ({
                  ...old,
                  [v[0]]: {
                    ...old[v[0]],
                    selling: e.target.value
                  }
                }))}
              />
            </label>

            <label>
              Original Price (₹)
              <input
                type="number"
                min="0"
                step="0.01"
                required
                value={f[v[0]]?.original ?? 0}
                onChange={e => F(old => ({
                  ...old,
                  [v[0]]: {
                    ...old[v[0]],
                    original: e.target.value
                  }
                }))}
              />
            </label>
          </div>
        ))}

        <div className="actions">
          <button
            type="button"
            className="secondary"
            onClick={close}
          >
            Cancel
          </button>

          <button className="primary">
            Save prices
          </button>
        </div>
      </form>
    </div>
  );
}

