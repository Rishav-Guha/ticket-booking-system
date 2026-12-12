import { useCallback, useEffect, useMemo, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import {
  ArrowDownRight,
  ArrowRight,
  CalendarDays,
  CircleCheck,
  Clock3,
  Compass,
  Filter,
  HardDriveDownload,
  Heart,
  LogIn,
  LogOut,
  MapPin,
  Menu,
  Music2,
  Plus,
  Search,
  ShieldCheck,
  Sparkles,
  Ticket,
  TicketCheck,
  Trash2,
  Trophy,
  Users,
  X
} from "lucide-react";

type User = { id: string; name: string; email: string; role: "user" | "admin" };
type Event = {
  id: string;
  eventCode: string;
  name: string;
  venue: string;
  category: string;
  dateTime: string;
  ticketPrice: number;
  seatsAvailable: number;
};
type Booking = {
  id: string;
  tickets: number;
  totalPrice: number;
  bookedAt: string;
  status: "confirmed" | "cancelled";
  event: Event;
  savedInBrowser?: boolean;
};
type AuthResponse = { user: User; token: string };
type View = "events" | "bookings" | "admin";
type Filters = {
  name: string;
  venue: string;
  category: string;
  dateFrom: string;
  dateTo: string;
  minPrice: string;
  maxPrice: string;
};

const API_URL = import.meta.env.VITE_API_URL ?? "";
const initialFilters: Filters = {
  name: "",
  venue: "",
  category: "",
  dateFrom: "",
  dateTo: "",
  minPrice: "",
  maxPrice: ""
};
const categories = ["All experiences", "concert", "conference", "sports", "theatre"];
const money = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  maximumFractionDigits: 0
});

async function api<T>(path: string, token?: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers);
  if (init?.body) headers.set("Content-Type", "application/json");
  if (token) headers.set("Authorization", `Bearer ${token}`);
  const response = await fetch(`${API_URL}/api${path}`, { ...init, headers });
  if (!response.ok) {
    const body = await response.json().catch(() => ({})) as { error?: string };
    throw new Error(body.error ?? `Request failed (${response.status})`);
  }
  if (response.status === 204) return undefined as T;
  return response.json() as Promise<T>;
}

function eventDate(dateTime: string, options?: Intl.DateTimeFormatOptions) {
  return new Intl.DateTimeFormat("en-IN", {
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
    ...options
  }).format(new Date(dateTime));
}

function localDateTimeValue(value: string) {
  const date = new Date(value);
  date.setMinutes(date.getMinutes() - date.getTimezoneOffset());
  return date.toISOString().slice(0, 16);
}

function categoryIcon(category: string) {
  if (category.toLowerCase() === "sports") return Trophy;
  if (category.toLowerCase() === "conference") return Users;
  return Music2;
}

function bookingStorageKey(userId: string): string {
  return `gather-bookings:${userId}`;
}

function isStoredBooking(value: unknown): value is Booking {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const booking = value as Record<string, unknown>;
  const event = booking.event;
  if (typeof event !== "object" || event === null || Array.isArray(event)) return false;
  const storedEvent = event as Record<string, unknown>;
  return typeof booking.id === "string" &&
    typeof booking.tickets === "number" &&
    typeof booking.totalPrice === "number" &&
    typeof booking.bookedAt === "string" &&
    (booking.savedInBrowser === undefined || typeof booking.savedInBrowser === "boolean") &&
    (booking.status === "confirmed" || booking.status === "cancelled") &&
    typeof storedEvent.id === "string" &&
    typeof storedEvent.eventCode === "string" &&
    typeof storedEvent.name === "string" &&
    typeof storedEvent.venue === "string" &&
    typeof storedEvent.category === "string" &&
    typeof storedEvent.dateTime === "string" &&
    typeof storedEvent.ticketPrice === "number" &&
    typeof storedEvent.seatsAvailable === "number";
}

function readStoredBookings(userId: string): Booking[] {
  const key = bookingStorageKey(userId);
  const stored = localStorage.getItem(key);
  if (!stored) return [];

  let parsed: unknown;
  try {
    parsed = JSON.parse(stored) as unknown;
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
    localStorage.removeItem(key);
    return [];
  }

  return Array.isArray(parsed) ? parsed.filter(isStoredBooking) : [];
}

function saveStoredBookings(userId: string, bookings: Booking[]): void {
  localStorage.setItem(bookingStorageKey(userId), JSON.stringify(bookings));
}

function updateStoredBooking(bookings: Booking[], updated: Booking): Booking[] {
  return [updated, ...bookings.filter((booking) => booking.id !== updated.id)];
}

function App() {
  const [user, setUser] = useState<User | null>(() => {
    const saved = localStorage.getItem("gather-user");
    return saved ? JSON.parse(saved) as User : null;
  });
  const [token, setToken] = useState<string | null>(() => localStorage.getItem("gather-token"));
  const [view, setView] = useState<View>("events");
  const [events, setEvents] = useState<Event[]>([]);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState("");
  const [authOpen, setAuthOpen] = useState(false);
  const [bookingEvent, setBookingEvent] = useState<Event | null>(null);
  const [adminDialog, setAdminDialog] = useState<
    { type: "event"; event?: Event } | { type: "seats"; event: Event } | null
  >(null);
  const [filters, setFilters] = useState<Filters>(initialFilters);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const notify = useCallback((text: string) => {
    setMessage(text);
    window.setTimeout(() => setMessage(""), 3800);
  }, []);

  const loadEvents = useCallback(async (nextFilters?: Filters) => {
    setLoading(true);
    try {
      const activeFilters = nextFilters ?? filters;
      const params = new URLSearchParams();
      Object.entries(activeFilters).forEach(([key, value]) => {
        if (value) params.set(key, value);
      });
      const hasFilters = params.size > 0;
      const result = await api<{ events: Event[] }>(
        `/events${hasFilters ? `/search?${params.toString()}` : ""}`,
        token ?? undefined
      );
      setEvents(result.events);
    } catch (error) {
      notify(error instanceof Error ? error.message : "Could not load events");
    } finally {
      setLoading(false);
    }
  }, [filters, notify, token]);

  const loadBookings = useCallback(async () => {
    if (!token || !user) {
      setBookings([]);
      return;
    }
    try {
      const result = await api<{ bookings: Booking[] }>("/bookings/me", token);
      const savedBookings = result.bookings.map((booking) => ({ ...booking, savedInBrowser: true }));
      try {
        saveStoredBookings(user.id, savedBookings);
        setBookings(savedBookings);
      } catch {
        setBookings(result.bookings);
        notify("Your tickets loaded, but this browser couldn't save a local copy.");
      }
    } catch (error) {
      notify(error instanceof Error ? error.message : "Could not load bookings");
    }
  }, [notify, token, user]);

  useEffect(() => {
    setBookings(user ? readStoredBookings(user.id) : []);
  }, [user?.id]);

  useEffect(() => {
    void loadEvents(initialFilters);
  }, []);

  useEffect(() => {
    if (view === "bookings") void loadBookings();
  }, [loadBookings, view]);

  const isAdmin = user?.role === "admin";
  const navigation = useMemo(() => [
    { id: "events" as const, label: "Discover", icon: Compass },
    ...(user ? [{ id: "bookings" as const, label: "My tickets", icon: TicketCheck }] : []),
    ...(isAdmin ? [{ id: "admin" as const, label: "Manage events", icon: ShieldCheck }] : [])
  ], [isAdmin, user]);

  function handleAuth(result: AuthResponse) {
    setUser(result.user);
    setToken(result.token);
    localStorage.setItem("gather-user", JSON.stringify(result.user));
    localStorage.setItem("gather-token", result.token);
    localStorage.setItem("gather-email", result.user.email);
    setAuthOpen(false);
    notify(`Welcome, ${result.user.name.split(" ")[0]}!`);
    void loadEvents();
  }

  function signOut() {
    localStorage.removeItem("gather-user");
    localStorage.removeItem("gather-token");
    setUser(null);
    setToken(null);
    setView("events");
    notify("You have been signed out");
  }

  async function submitSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await loadEvents(filters);
  }

  async function bookTickets(tickets: number) {
    if (!bookingEvent || !token || !user) return;
    const result = await api<{
      booking: Pick<Booking, "id" | "tickets" | "totalPrice" | "bookedAt" | "status">;
    }>(`/events/${bookingEvent.id}/book`, token, {
      method: "POST",
      body: JSON.stringify({ tickets })
    });
    const booking: Booking = { ...result.booking, event: bookingEvent };
    const updatedBookings = updateStoredBooking(bookings, booking);
    setBookings(updatedBookings);
    setBookingEvent(null);
    setView("bookings");
    try {
      const savedBookings = updatedBookings.map((item) => ({ ...item, savedInBrowser: true }));
      saveStoredBookings(user.id, savedBookings);
      setBookings(savedBookings);
      notify(`${booking.tickets} ${booking.tickets === 1 ? "ticket" : "tickets"} booked and saved to this browser.`);
    } catch {
      notify("Your booking is confirmed, but this browser couldn't save a local copy. It is still available in My tickets.");
    }
    void loadEvents();
  }

  async function cancelBooking(booking: Booking) {
    try {
      await api(`/bookings/${booking.id}/cancel`, token ?? undefined, { method: "POST" });
      notify("Booking cancelled. Your seats have been returned.");
      await loadBookings();
      await loadEvents();
    } catch (error) {
      notify(error instanceof Error ? error.message : "Could not cancel booking");
    }
  }

  async function saveEvent(event: EventFormValues, id?: string) {
    const saved = await api<{ event: Event }>(id ? `/events/${id}` : "/events", token ?? undefined, {
      method: id ? "PUT" : "POST",
      body: JSON.stringify({ ...event, dateTime: new Date(event.dateTime).toISOString() })
    });
    setAdminDialog(null);
    notify(id ? "Event details updated" : "Your event is live");
    await loadEvents();
    return saved.event;
  }

  async function addSeats(event: Event, seats: number) {
    await api(`/events/${event.id}/add-seats`, token ?? undefined, {
      method: "POST",
      body: JSON.stringify({ seats })
    });
    setAdminDialog(null);
    notify(`${seats} seats added to ${event.name}`);
    await loadEvents();
  }

  async function deleteEvent(event: Event) {
    if (!window.confirm(`Delete "${event.name}"? This cannot be undone.`)) return;
    try {
      await api(`/events/${event.id}`, token ?? undefined, { method: "DELETE" });
      notify("Event removed");
      await loadEvents();
    } catch (error) {
      notify(error instanceof Error ? error.message : "Could not delete event");
    }
  }

  return (
    <div className="min-h-screen bg-[#f7f7f5] text-slate-900">
      <header className="sticky top-0 z-30 border-b border-slate-200/75 bg-[#f7f7f5]/95 backdrop-blur-xl">
        <div className="mx-auto flex h-[76px] max-w-[1440px] items-center justify-between px-5 sm:px-8 lg:px-12">
          <button className="group flex items-center gap-2.5" onClick={() => setView("events")} aria-label="Gather home">
            <span className="grid size-10 place-items-center rounded-2xl bg-[#dcff58] text-slate-950 shadow-[0_8px_24px_-12px_#a5cb26]">
              <Ticket size={21} strokeWidth={2.2} />
            </span>
            <span className="font-display text-[22px] font-extrabold tracking-[-1.3px]">gather<span className="text-[#829a26]">.</span></span>
          </button>

          <nav className="hidden items-center gap-1 md:flex" aria-label="Main navigation">
            {navigation.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  onClick={() => setView(item.id)}
                  className={`flex items-center gap-2 rounded-full px-4 py-2.5 text-sm font-semibold transition ${
                    view === item.id ? "bg-slate-900 text-white" : "text-slate-600 hover:bg-white hover:text-slate-950"
                  }`}
                >
                  <Icon size={16} /> {item.label}
                </button>
              );
            })}
          </nav>

          <div className="hidden items-center gap-3 md:flex">
            {user ? (
              <>
                <span className="hidden text-sm font-medium text-slate-600 lg:block">
                  Hey, {user.name.split(" ")[0]}
                </span>
                <button onClick={signOut} className="icon-button" aria-label="Sign out" title="Sign out">
                  <LogOut size={18} />
                </button>
              </>
            ) : (
              <>
                <button onClick={() => setAuthOpen(true)} className="px-3 py-2 text-sm font-semibold text-slate-700 hover:text-slate-950">
                  Sign in
                </button>
                <button onClick={() => setAuthOpen(true)} className="button-dark px-5 py-3 text-sm">
                  Get started <ArrowRight size={15} />
                </button>
              </>
            )}
          </div>

          <button
            onClick={() => setMobileMenuOpen((open) => !open)}
            className="grid size-10 place-items-center rounded-[13px] text-slate-600 transition hover:bg-white hover:text-slate-950 md:hidden"
            aria-label="Toggle menu"
          >
            {mobileMenuOpen ? <X size={20} /> : <Menu size={20} />}
          </button>
        </div>
        {mobileMenuOpen && (
          <nav className="grid gap-1 border-t border-slate-200 px-5 py-3 md:hidden">
            {navigation.map((item) => (
              <button
                key={item.id}
                onClick={() => { setView(item.id); setMobileMenuOpen(false); }}
                className="flex items-center gap-3 rounded-xl px-3 py-3 text-left font-semibold hover:bg-white"
              >
                <item.icon size={18} /> {item.label}
              </button>
            ))}
            {user ? (
              <button onClick={signOut} className="flex items-center gap-3 rounded-xl px-3 py-3 text-left font-semibold hover:bg-white">
                <LogOut size={18} /> Sign out
              </button>
            ) : (
              <button onClick={() => { setAuthOpen(true); setMobileMenuOpen(false); }} className="flex items-center gap-3 rounded-xl px-3 py-3 text-left font-semibold hover:bg-white">
                <LogIn size={18} /> Sign in
              </button>
            )}
          </nav>
        )}
      </header>

      <main className="mx-auto max-w-[1440px] px-5 pb-20 pt-8 sm:px-8 lg:px-12 lg:pt-12">
        {view === "events" && (
          <>
            <section className="hero-panel relative overflow-hidden rounded-[30px] px-6 py-10 sm:px-10 sm:py-14 lg:min-h-[334px] lg:px-14 lg:py-14">
              <div className="relative z-10 max-w-2xl">
                <div className="mb-5 inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-3.5 py-2 text-[11px] font-bold uppercase tracking-[1.4px] text-lime-200">
                  <Sparkles size={14} /> Your city, a little more alive
                </div>
                <h1 className="font-display max-w-xl text-[42px] font-bold leading-[1.05] tracking-[-2.2px] text-white sm:text-[55px] lg:text-[62px]">
                  Make plans.<br />Keep the <span className="text-[#dcff58]">moment.</span>
                </h1>
                <p className="mt-4 max-w-md text-sm leading-6 text-slate-300 sm:text-base">
                  From front-row nights to new-found favourites — find the things worth going out for.
                </p>
                <button
                  onClick={() => document.getElementById("discover")?.scrollIntoView({ behavior: "smooth" })}
                  className="mt-6 inline-flex items-center gap-2 rounded-full bg-[#dcff58] px-5 py-3 text-sm font-bold text-slate-950 transition hover:bg-lime-300"
                >
                  Explore what&apos;s on <ArrowDownRight size={16} />
                </button>
              </div>
              <div className="hero-orbit absolute -right-12 -top-32 hidden size-[540px] rounded-full border border-white/10 lg:block" />
              <div className="hero-orbit absolute -right-2 -top-20 hidden size-[420px] rounded-full border border-white/10 lg:block" />
              <div className="hero-ticket absolute right-[11%] top-[15%] hidden h-[214px] w-[285px] rotate-[7deg] rounded-[26px] border border-white/15 bg-white/[0.08] p-5 shadow-2xl backdrop-blur-sm lg:block">
                <div className="flex items-start justify-between">
                  <span className="rounded-full bg-[#dcff58] px-3 py-1 text-[10px] font-extrabold uppercase tracking-wider text-slate-950">Tonight</span>
                  <span className="text-xs text-white/65">GATHER / 026</span>
                </div>
                <div className="mt-10">
                  <p className="text-xs font-medium uppercase tracking-[2px] text-white/55">A night to remember</p>
                  <p className="mt-2 font-display text-[29px] font-bold leading-tight text-white">Live &<br />loud.</p>
                </div>
                <div className="mt-5 flex items-center justify-between border-t border-dashed border-white/20 pt-3">
                  <span className="text-xs text-white/65">Doors open at 7:30</span>
                  <span className="grid size-9 place-items-center rounded-full bg-white/10"><Ticket size={16} className="text-[#dcff58]" /></span>
                </div>
              </div>
              <div className="absolute -bottom-16 right-[36%] hidden size-44 rounded-full bg-[#dcff58]/10 blur-3xl lg:block" />
            </section>

            <section id="discover" className="scroll-mt-24 pt-12">
              <div className="mb-7 flex flex-wrap items-end justify-between gap-4">
                <div>
                  <p className="section-eyebrow"><span className="eyebrow-dot" /> THE GOOD STUFF</p>
                  <h2 className="mt-2 font-display text-[32px] font-bold tracking-[-1.3px] sm:text-[38px]">Find your next thing</h2>
                </div>
                <p className="mb-1 text-sm text-slate-500">A good plan is closer than you think.</p>
              </div>

              <form onSubmit={submitSearch} className="filter-panel mb-8 grid gap-3 rounded-2xl border border-slate-200/80 bg-white p-3 sm:grid-cols-2 lg:grid-cols-[1.45fr_1.1fr_1fr_1fr_1fr_0.8fr_0.8fr_auto] lg:items-center">
                <label className="filter-field">
                  <Search size={17} className="shrink-0 text-slate-400" />
                  <input value={filters.name} onChange={(event) => setFilters({ ...filters, name: event.target.value })} placeholder="What are you looking for?" aria-label="Event name" />
                </label>
                <label className="filter-field">
                  <MapPin size={17} className="shrink-0 text-slate-400" />
                  <input value={filters.venue} onChange={(event) => setFilters({ ...filters, venue: event.target.value })} placeholder="Venue" aria-label="Venue" />
                </label>
                <label className="filter-field">
                  <Filter size={16} className="shrink-0 text-slate-400" />
                  <select value={filters.category} onChange={(event) => setFilters({ ...filters, category: event.target.value })} aria-label="Category">
                    {categories.map((category) => <option key={category} value={category === "All experiences" ? "" : category}>{category === "All experiences" ? "All categories" : category}</option>)}
                  </select>
                </label>
                <label className="filter-field">
                  <CalendarDays size={16} className="shrink-0 text-slate-400" />
                  <input type="date" value={filters.dateFrom} onChange={(event) => setFilters({ ...filters, dateFrom: event.target.value })} aria-label="Start date" />
                </label>
                <label className="filter-field">
                  <CalendarDays size={16} className="shrink-0 text-slate-400" />
                  <input type="date" value={filters.dateTo} onChange={(event) => setFilters({ ...filters, dateTo: event.target.value })} aria-label="End date" />
                </label>
                <label className="filter-field">
                  <span className="text-xs text-slate-500">₹ min</span>
                  <input type="number" min="0" value={filters.minPrice} onChange={(event) => setFilters({ ...filters, minPrice: event.target.value })} placeholder="Any" aria-label="Minimum price" />
                </label>
                <label className="filter-field">
                  <span className="text-xs text-slate-500">₹ max</span>
                  <input type="number" min="0" value={filters.maxPrice} onChange={(event) => setFilters({ ...filters, maxPrice: event.target.value })} placeholder="Any" aria-label="Maximum price" />
                </label>
                <button type="submit" className="button-dark justify-center px-5 py-3.5"><Search size={16} /> Search</button>
              </form>

              <div className="mb-5 flex items-center justify-between">
                <p className="text-sm font-semibold text-slate-600">
                  {loading ? "Finding your next favourite…" : `${events.length} ${events.length === 1 ? "experience" : "experiences"} to explore`}
                </p>
                {(filters.name || filters.venue || filters.category || filters.dateFrom || filters.dateTo || filters.minPrice || filters.maxPrice) && (
                  <button
                    className="text-sm font-semibold text-slate-500 underline decoration-slate-300 underline-offset-4 hover:text-slate-900"
                    onClick={() => { setFilters(initialFilters); void loadEvents(initialFilters); }}
                  >
                    Clear filters
                  </button>
                )}
              </div>

              {loading ? (
                <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
                  {[0, 1, 2].map((item) => <div key={item} className="h-[372px] animate-pulse rounded-3xl bg-slate-200/70" />)}
                </div>
              ) : events.length ? (
                <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
                  {events.map((event, index) => (
                    <EventCard
                      key={event.id}
                      event={event}
                      index={index}
                      signedIn={Boolean(user)}
                      onBook={() => user ? setBookingEvent(event) : setAuthOpen(true)}
                    />
                  ))}
                </div>
              ) : (
                <div className="empty-panel rounded-3xl border border-dashed border-slate-300 bg-white px-6 py-14 text-center">
                  <span className="mx-auto grid size-14 place-items-center rounded-2xl bg-[#f1f3eb] text-slate-800"><Compass size={23} /></span>
                  <h3 className="mt-4 font-display text-xl font-bold">Nothing on the calendar just yet</h3>
                  <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-slate-500">Try another search, or check back soon — there&apos;s always something good around the corner.</p>
                  {isAdmin && <button className="button-dark mx-auto mt-5" onClick={() => setAdminDialog({ type: "event" })}><Plus size={16} /> Add an event</button>}
                </div>
              )}
            </section>

            <section className="mt-14 grid gap-4 rounded-3xl bg-[#e9eddc] p-6 sm:grid-cols-3 sm:p-8">
              <Perk icon={<Ticket size={18} />} title="Easy booking" description="Your next night out, sorted in a few taps." />
              <Perk icon={<ShieldCheck size={18} />} title="A seat is yours" description="Instant confirmation, no guesswork." />
              <Perk icon={<Heart size={18} />} title="Made for memories" description="More doing. Less scrolling." />
            </section>
          </>
        )}

        {view === "bookings" && (
          <section className="pt-4">
            <div className="mb-9 flex flex-wrap items-end justify-between gap-4">
              <div>
                <p className="section-eyebrow"><span className="eyebrow-dot" /> YOUR PLANS</p>
                <h1 className="mt-2 font-display text-[38px] font-bold tracking-[-1.5px]">My tickets</h1>
                <p className="mt-2 text-sm text-slate-500">Your confirmed tickets are saved in this browser and synced to your account.</p>
              </div>
              <button className="button-dark" onClick={() => setView("events")}><Compass size={16} /> Discover events</button>
            </div>
            {bookings.length ? (
              <div className="grid gap-4">
                {bookings.map((booking) => (
                  <BookingCard key={booking.id} booking={booking} onCancel={() => void cancelBooking(booking)} />
                ))}
              </div>
            ) : (
              <div className="empty-panel rounded-3xl border border-dashed border-slate-300 bg-white px-6 py-16 text-center">
                <span className="mx-auto grid size-14 place-items-center rounded-2xl bg-[#f1f3eb] text-slate-800"><Ticket size={23} /></span>
                <h2 className="mt-4 font-display text-xl font-bold">Your next story starts here</h2>
                <p className="mt-2 text-sm text-slate-500">You haven&apos;t booked any events yet.</p>
                <button className="button-dark mx-auto mt-5" onClick={() => setView("events")}>Browse events <ArrowRight size={15} /></button>
              </div>
            )}
          </section>
        )}

        {view === "admin" && isAdmin && (
          <section className="pt-4">
            <div className="mb-9 flex flex-wrap items-end justify-between gap-4">
              <div>
                <p className="section-eyebrow"><span className="eyebrow-dot" /> EVENT OPERATIONS</p>
                <h1 className="mt-2 font-display text-[38px] font-bold tracking-[-1.5px]">Manage events</h1>
                <p className="mt-2 text-sm text-slate-500">Keep the calendar fresh and the good times rolling.</p>
              </div>
              <button className="button-dark" onClick={() => setAdminDialog({ type: "event" })}><Plus size={17} /> Create event</button>
            </div>
            {events.length ? (
              <div className="overflow-hidden rounded-3xl border border-slate-200 bg-white">
                <div className="hidden grid-cols-[2fr_1.2fr_1fr_0.7fr_1.3fr] gap-4 border-b border-slate-100 bg-slate-50/80 px-6 py-4 text-[11px] font-bold uppercase tracking-[1px] text-slate-500 md:grid">
                  <span>Event</span><span>When & where</span><span>Price</span><span>Seats</span><span className="text-right">Actions</span>
                </div>
                <div className="divide-y divide-slate-100">
                  {events.map((event) => (
                    <div key={event.id} className="grid gap-4 px-5 py-5 md:grid-cols-[2fr_1.2fr_1fr_0.7fr_1.3fr] md:items-center md:px-6">
                      <div><p className="font-bold">{event.name}</p><p className="mt-1 text-xs text-slate-500">{event.eventCode} · {event.category}</p></div>
                      <div><p className="text-sm font-medium">{eventDate(event.dateTime)}</p><p className="mt-1 text-xs text-slate-500">{event.venue}</p></div>
                      <p className="text-sm font-bold">{money.format(event.ticketPrice)}</p>
                      <p className="text-sm font-semibold">{event.seatsAvailable} <span className="text-xs font-normal text-slate-500">left</span></p>
                      <div className="flex flex-wrap gap-2 md:justify-end">
                        <button className="admin-action" onClick={() => setAdminDialog({ type: "seats", event })}><Plus size={14} /> Seats</button>
                        <button className="admin-action" onClick={() => setAdminDialog({ type: "event", event })}>Edit</button>
                        <button className="admin-action admin-action-danger" onClick={() => void deleteEvent(event)} aria-label={`Delete ${event.name}`}><Trash2 size={14} /></button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <div className="empty-panel rounded-3xl border border-dashed border-slate-300 bg-white px-6 py-16 text-center">
                <span className="mx-auto grid size-14 place-items-center rounded-2xl bg-[#f1f3eb]"><CalendarDays size={23} /></span>
                <h2 className="mt-4 font-display text-xl font-bold">Your calendar is wide open</h2>
                <p className="mt-2 text-sm text-slate-500">Create the first event and give people something to look forward to.</p>
                <button className="button-dark mx-auto mt-5" onClick={() => setAdminDialog({ type: "event" })}><Plus size={16} /> Create an event</button>
              </div>
            )}
          </section>
        )}

        <footer className="mt-16 flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-6 text-xs text-slate-500">
          <span className="font-display text-sm font-extrabold tracking-tight text-slate-900">gather<span className="text-[#829a26]">.</span></span>
          <span>Go make a memory. We&apos;ll keep your seat warm.</span>
          <span>© {new Date().getFullYear()} Gather</span>
        </footer>
      </main>

      {authOpen && <AuthModal onClose={() => setAuthOpen(false)} onSuccess={handleAuth} />}
      {bookingEvent && (
        <BookingModal
          event={bookingEvent}
          onClose={() => setBookingEvent(null)}
          onSubmit={bookTickets}
          onError={(error) => notify(error instanceof Error ? error.message : "Could not complete booking")}
        />
      )}
      {adminDialog?.type === "event" && (
        <EventEditor
          event={adminDialog.event}
          onClose={() => setAdminDialog(null)}
          onSave={saveEvent}
          onError={(error) => notify(error instanceof Error ? error.message : "Could not save event")}
        />
      )}
      {adminDialog?.type === "seats" && (
        <SeatsModal
          event={adminDialog.event}
          onClose={() => setAdminDialog(null)}
          onSave={addSeats}
          onError={(error) => notify(error instanceof Error ? error.message : "Could not add seats")}
        />
      )}
      {message && (
        <div role="status" className="toast-message fixed bottom-5 left-1/2 z-[70] flex -translate-x-1/2 items-center gap-2 rounded-2xl bg-slate-950 px-5 py-3.5 text-sm font-semibold text-white shadow-xl">
          <CircleCheck size={18} className="text-[#dcff58]" /> {message}
        </div>
      )}
    </div>
  );
}

function EventCard({ event, index, signedIn, onBook }: {
  event: Event;
  index: number;
  signedIn: boolean;
  onBook: () => void;
}) {
  const Icon = categoryIcon(event.category);
  const started = Date.parse(event.dateTime) <= Date.now();
  const soldOut = event.seatsAvailable === 0;
  const artwork = ["artwork-lime", "artwork-violet", "artwork-orange"][index % 3];
  return (
    <article className="event-card group overflow-hidden rounded-[24px] border border-slate-200/80 bg-white transition duration-300 hover:-translate-y-1 hover:shadow-[0_24px_70px_-38px_rgba(15,23,42,.35)]">
      <div className={`event-art ${artwork} relative h-[176px] overflow-hidden px-5 py-4`}>
        <div className="absolute inset-0 event-art-grain" />
        <div className="relative flex items-start justify-between">
          <span className="rounded-full border border-white/35 bg-white/50 px-3 py-1.5 text-[10px] font-extrabold uppercase tracking-[1.3px] text-slate-800 backdrop-blur-md">{event.category}</span>
          <button className="grid size-9 place-items-center rounded-full border border-white/40 bg-white/40 text-slate-800 transition hover:bg-white/80" aria-label={`Save ${event.name}`}>
            <Heart size={16} />
          </button>
        </div>
        <div className="relative mt-7 flex items-end justify-between">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-[1.3px] text-slate-800/65">{eventDate(event.dateTime, { weekday: undefined, hour: undefined, minute: undefined })}</p>
            <p className="mt-1 font-display text-[25px] font-extrabold leading-tight tracking-[-1px] text-slate-900">{event.name}</p>
          </div>
          <span className="grid size-12 shrink-0 place-items-center rounded-2xl border border-white/50 bg-white/45 text-slate-900 backdrop-blur-sm"><Icon size={22} strokeWidth={1.8} /></span>
        </div>
      </div>
      <div className="p-5">
        <div className="flex items-center gap-2 text-sm text-slate-500">
          <MapPin size={15} className="shrink-0 text-slate-400" /><span className="truncate">{event.venue}</span>
        </div>
        <div className="mt-2 flex items-center gap-2 text-sm text-slate-500">
          <Clock3 size={15} className="shrink-0 text-slate-400" />{eventDate(event.dateTime)}
        </div>
        <div className="mt-5 flex items-end justify-between border-t border-slate-100 pt-4">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-[1.1px] text-slate-400">Starting from</p>
            <p className="mt-0.5 font-display text-xl font-bold tracking-tight text-slate-900">{money.format(event.ticketPrice)}<span className="ml-1 text-xs font-medium text-slate-500">/ person</span></p>
          </div>
          <button
            onClick={onBook}
            disabled={soldOut || started}
            className={`book-button ${soldOut || started ? "cursor-not-allowed bg-slate-100 text-slate-400" : "bg-slate-900 text-white hover:bg-[#dcff58] hover:text-slate-950"}`}
            aria-label={`${soldOut ? "Sold out" : started ? "Event started" : `Book ${event.name}`}`}
          >
            {soldOut ? "Sold out" : started ? "Started" : signedIn ? "Book now" : "Get tickets"} <ArrowRight size={14} />
          </button>
        </div>
        <p className={`mt-3 text-[11px] font-medium ${soldOut ? "text-rose-600" : event.seatsAvailable < 10 ? "text-amber-700" : "text-slate-400"}`}>
          {soldOut ? "All seats have been claimed" : `${event.seatsAvailable} ${event.seatsAvailable === 1 ? "seat" : "seats"} left`}
        </p>
      </div>
    </article>
  );
}

function BookingCard({ booking, onCancel }: { booking: Booking; onCancel: () => void }) {
  const cancellable = booking.status === "confirmed" && Date.parse(booking.event.dateTime) > Date.now();
  return (
    <article className="flex flex-col gap-5 rounded-3xl border border-slate-200 bg-white p-5 sm:flex-row sm:items-center sm:p-6">
      <div className="grid size-[68px] shrink-0 place-items-center rounded-2xl bg-[#edfad0] text-slate-900">
        <TicketCheck size={27} strokeWidth={1.7} />
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="font-display text-xl font-bold tracking-tight">{booking.event.name}</h2>
          <span className={`rounded-full px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider ${booking.status === "confirmed" ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-500"}`}>
            {booking.status}
          </span>
          {booking.savedInBrowser && (
            <span className="inline-flex items-center gap-1 rounded-full bg-lime-50 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-lime-800">
              <HardDriveDownload size={12} /> Saved in browser
            </span>
          )}
        </div>
        <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm text-slate-500">
          <span className="inline-flex items-center gap-1.5"><CalendarDays size={14} />{eventDate(booking.event.dateTime)}</span>
          <span className="inline-flex items-center gap-1.5"><MapPin size={14} />{booking.event.venue}</span>
        </div>
      </div>
      <div className="flex items-center justify-between gap-6 border-t border-slate-100 pt-4 sm:border-l sm:border-t-0 sm:pl-6 sm:pt-0">
        <div>
          <p className="text-xs text-slate-500">{booking.tickets} {booking.tickets === 1 ? "ticket" : "tickets"}</p>
          <p className="mt-1 font-display text-lg font-bold">{money.format(booking.totalPrice)}</p>
        </div>
        {cancellable && <button className="cancel-button" onClick={onCancel}>Cancel booking</button>}
      </div>
    </article>
  );
}

function Perk({ icon, title, description }: { icon: ReactNode; title: string; description: string }) {
  return (
    <div className="flex items-start gap-3">
      <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-white text-slate-900">{icon}</span>
      <div><h3 className="text-sm font-bold">{title}</h3><p className="mt-1 text-xs leading-5 text-slate-600">{description}</p></div>
    </div>
  );
}

function ModalShell({ children, onClose, wide = false }: { children: ReactNode; onClose: () => void; wide?: boolean }) {
  return (
    <div className="modal-backdrop fixed inset-0 z-50 flex items-center justify-center overflow-y-auto p-4" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div className={`modal-panel relative my-auto w-full ${wide ? "max-w-2xl" : "max-w-md"} rounded-[28px] bg-white p-6 shadow-2xl sm:p-8`}>
        <button onClick={onClose} className="icon-button absolute right-4 top-4" aria-label="Close dialog"><X size={19} /></button>
        {children}
      </div>
    </div>
  );
}

function AuthModal({ onClose, onSuccess }: { onClose: () => void; onSuccess: (result: AuthResponse) => void }) {
  const [mode, setMode] = useState<"login" | "register">("login");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setBusy(true);
    const data = new FormData(event.currentTarget);
    const body = Object.fromEntries(data.entries());
    try {
      const result = await api<AuthResponse>(`/auth/${mode === "login" ? "login" : "register"}`, undefined, {
        method: "POST",
        body: JSON.stringify(body)
      });
      onSuccess(result);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Something went wrong");
    } finally {
      setBusy(false);
    }
  }
  return (
    <ModalShell onClose={onClose}>
      <div className="mb-5 grid size-12 place-items-center rounded-2xl bg-[#edfad0]"><Ticket size={23} /></div>
      <p className="section-eyebrow"><span className="eyebrow-dot" /> {mode === "login" ? "GOOD TO SEE YOU" : "JOIN THE FUN"}</p>
      <h2 className="mt-2 pr-7 font-display text-[29px] font-bold tracking-[-1px]">{mode === "login" ? "Pick up where you left off." : "Your next great night starts here."}</h2>
      <p className="mt-2 text-sm text-slate-500">{mode === "login" ? "Sign in to book and manage your tickets." : "Create an account to book your favourite experiences."}</p>
      <form className="mt-6 grid gap-4" onSubmit={submit}>
        {mode === "register" && <FormField label="Your name" name="name" placeholder="Alex Morgan" autoComplete="name" />}
        <FormField label="Email address" name="email" placeholder="you@example.com" type="email" autoComplete="email" defaultValue={mode === "login" ? localStorage.getItem("gather-email") ?? "" : undefined} />
        <FormField label="Password" name="password" placeholder="At least 8 characters" type="password" autoComplete={mode === "login" ? "current-password" : "new-password"} />
        {error && <p role="alert" className="rounded-xl bg-rose-50 px-3 py-2.5 text-sm font-medium text-rose-700">{error}</p>}
        <button disabled={busy} className="button-dark mt-1 w-full justify-center py-3.5 disabled:opacity-60">
          {busy ? "One moment…" : mode === "login" ? "Sign in" : "Create account"} <ArrowRight size={16} />
        </button>
        <p className="text-center text-[11px] leading-5 text-slate-400">Your email and sign-in session are remembered on this device. Gather never saves your password; your browser can offer to save it securely.</p>
      </form>
      <p className="mt-5 text-center text-sm text-slate-500">
        {mode === "login" ? "New around here? " : "Already have an account? "}
        <button className="font-bold text-slate-900 underline underline-offset-4" onClick={() => { setMode(mode === "login" ? "register" : "login"); setError(""); }}>
          {mode === "login" ? "Create an account" : "Sign in"}
        </button>
      </p>
    </ModalShell>
  );
}

function FormField({ label, name, placeholder, type = "text", autoComplete, defaultValue }: {
  label: string;
  name: string;
  placeholder?: string;
  type?: string;
  autoComplete?: string;
  defaultValue?: string;
}) {
  return (
    <label className="grid gap-1.5 text-sm font-semibold text-slate-700">
      {label}
      <input className="form-input" name={name} type={type} placeholder={placeholder} autoComplete={autoComplete} defaultValue={defaultValue} required />
    </label>
  );
}

function BookingModal({ event, onClose, onSubmit, onError }: {
  event: Event;
  onClose: () => void;
  onSubmit: (tickets: number) => Promise<void>;
  onError: (error: unknown) => void;
}) {
  const [tickets, setTickets] = useState(1);
  const [busy, setBusy] = useState(false);
  const total = tickets * event.ticketPrice;
  async function submit(eventForm: FormEvent<HTMLFormElement>) {
    eventForm.preventDefault();
    setBusy(true);
    try {
      await onSubmit(tickets);
    } catch (error) {
      onError(error);
    } finally {
      setBusy(false);
    }
  }
  return (
    <ModalShell onClose={onClose}>
      <div className="mb-5 grid size-12 place-items-center rounded-2xl bg-[#edfad0]"><TicketCheck size={23} /></div>
      <p className="section-eyebrow"><span className="eyebrow-dot" /> YOUR NIGHT OUT</p>
      <h2 className="mt-2 pr-7 font-display text-[28px] font-bold tracking-[-1px]">{event.name}</h2>
      <p className="mt-2 text-sm text-slate-500">{eventDate(event.dateTime)} · {event.venue}</p>
      <form onSubmit={submit} className="mt-6">
        <label className="flex items-center justify-between rounded-2xl border border-slate-200 p-4">
          <span><span className="block text-sm font-bold">Number of tickets</span><span className="mt-1 block text-xs text-slate-500">{event.seatsAvailable} seats available</span></span>
          <input className="count-input" type="number" min="1" max={Math.min(event.seatsAvailable, 1000)} value={tickets} onChange={(change) => setTickets(Math.max(1, Math.min(event.seatsAvailable, Number(change.target.value))))} required />
        </label>
        <div className="mt-4 flex items-center justify-between border-b border-slate-100 py-3 text-sm text-slate-500">
          <span>{money.format(event.ticketPrice)} × {tickets}</span><span>{money.format(total)}</span>
        </div>
        <div className="flex items-center justify-between py-4">
          <span className="text-sm font-bold">Total</span><span className="font-display text-2xl font-bold">{money.format(total)}</span>
        </div>
        <button disabled={busy || event.seatsAvailable < 1} className="button-dark w-full justify-center py-3.5 disabled:opacity-60">
          {busy ? "Confirming…" : "Confirm booking"} <ArrowRight size={16} />
        </button>
        <p className="mt-3 text-center text-[11px] text-slate-400">Your booking is confirmed immediately. Pay at the venue.</p>
      </form>
    </ModalShell>
  );
}

type EventFormValues = {
  eventCode: string;
  name: string;
  venue: string;
  category: string;
  dateTime: string;
  ticketPrice: number;
  seatsAvailable: number;
};

function EventEditor({ event, onClose, onSave, onError }: {
  event?: Event;
  onClose: () => void;
  onSave: (event: EventFormValues, id?: string) => Promise<Event>;
  onError: (error: unknown) => void;
}) {
  const [busy, setBusy] = useState(false);
  async function submit(form: FormEvent<HTMLFormElement>) {
    form.preventDefault();
    const data = new FormData(form.currentTarget);
    const dateTime = String(data.get("dateTime"));
    if (!dateTime) return;
    setBusy(true);
    try {
      await onSave({
        eventCode: String(data.get("eventCode")),
        name: String(data.get("name")),
        venue: String(data.get("venue")),
        category: String(data.get("category")),
        dateTime,
        ticketPrice: Number(data.get("ticketPrice")),
        seatsAvailable: Number(data.get("seatsAvailable"))
      }, event?.id);
    } catch (error) {
      onError(error);
    } finally {
      setBusy(false);
    }
  }
  return (
    <ModalShell onClose={onClose} wide>
      <p className="section-eyebrow"><span className="eyebrow-dot" /> EVENT DETAILS</p>
      <h2 className="mt-2 pr-8 font-display text-[29px] font-bold tracking-[-1px]">{event ? "Edit event" : "Bring it to life"}</h2>
      <p className="mt-2 text-sm text-slate-500">A few details and it&apos;s ready to find its people.</p>
      <form onSubmit={submit} className="mt-6 grid gap-4 sm:grid-cols-2">
        <FormField label="Event name" name="name" placeholder="A night under the lights" defaultValue={event?.name} />
        <FormField label="Event code" name="eventCode" placeholder="NIGHT-2027" defaultValue={event?.eventCode} />
        <FormField label="Venue" name="venue" placeholder="The Grand Hall" defaultValue={event?.venue} />
        <label className="grid gap-1.5 text-sm font-semibold text-slate-700">Category
          <select className="form-input" name="category" defaultValue={event?.category ?? "concert"} required>
            {["concert", "conference", "sports", "theatre", "festival", "other"].map((item) => <option key={item} value={item}>{item[0].toUpperCase() + item.slice(1)}</option>)}
          </select>
        </label>
        <label className="grid gap-1.5 text-sm font-semibold text-slate-700">Date & time
          <input className="form-input" name="dateTime" type="datetime-local" min={new Date().toISOString().slice(0, 16)} defaultValue={event ? localDateTimeValue(event.dateTime) : ""} required />
        </label>
        <label className="grid gap-1.5 text-sm font-semibold text-slate-700">Ticket price (₹)
          <input className="form-input" name="ticketPrice" type="number" min="0" step="0.01" placeholder="499" defaultValue={event?.ticketPrice} required />
        </label>
        <label className="grid gap-1.5 text-sm font-semibold text-slate-700 sm:col-span-2">Seats available
          <input className="form-input" name="seatsAvailable" type="number" min="0" max="1000000" placeholder="120" defaultValue={event?.seatsAvailable} required />
        </label>
        <button disabled={busy} className="button-dark mt-1 justify-center py-3.5 sm:col-span-2 disabled:opacity-60">
          {busy ? "Saving…" : event ? "Save changes" : "Create event"} <ArrowRight size={16} />
        </button>
      </form>
    </ModalShell>
  );
}

function SeatsModal({ event, onClose, onSave, onError }: {
  event: Event;
  onClose: () => void;
  onSave: (event: Event, seats: number) => Promise<void>;
  onError: (error: unknown) => void;
}) {
  const [seats, setSeats] = useState(50);
  const [busy, setBusy] = useState(false);
  async function submit(form: FormEvent<HTMLFormElement>) {
    form.preventDefault();
    setBusy(true);
    try {
      await onSave(event, seats);
    } catch (error) {
      onError(error);
    } finally {
      setBusy(false);
    }
  }
  return (
    <ModalShell onClose={onClose}>
      <div className="mb-5 grid size-12 place-items-center rounded-2xl bg-[#edfad0]"><Plus size={23} /></div>
      <p className="section-eyebrow"><span className="eyebrow-dot" /> MORE ROOM, MORE MEMORIES</p>
      <h2 className="mt-2 pr-8 font-display text-[28px] font-bold tracking-[-1px]">Add seats</h2>
      <p className="mt-2 text-sm text-slate-500">{event.name} · currently {event.seatsAvailable} available</p>
      <form onSubmit={submit} className="mt-6 grid gap-4">
        <label className="grid gap-1.5 text-sm font-semibold text-slate-700">Additional seats
          <input className="form-input" type="number" min="1" max="1000000" value={seats} onChange={(change) => setSeats(Number(change.target.value))} required />
        </label>
        <button disabled={busy} className="button-dark justify-center py-3.5 disabled:opacity-60">{busy ? "Adding…" : "Add seats"} <ArrowRight size={16} /></button>
      </form>
    </ModalShell>
  );
}

export default App;
