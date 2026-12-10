import React, { useEffect, useMemo, useState, useRef } from "react";
import { db, configured } from "./lib/db";
import {
  Wine, ClipboardList, Tags, IndianRupee, ChartNoAxesColumn, History,
  PieChart, Printer, LogOut, Plus, Save, Search, ShieldCheck,
  CalendarDays, RefreshCw, Pencil, Trash2
} from "lucide-react";

const CATS = [
  "Brandy", "Whisky", "Rum", "Vodka", "Gin",
  "Beer", "Breezer", "Wine", "Water & Cool Drinks"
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
  const loadDayRequest = useRef(0);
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
    if (profile?.role === "admin" && page === "stock") loadDay();
    if (profile?.role === "admin" && page === "reports") loadReports();
  }, [profile, page, date, brands, brandVolumes]);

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