import React, { useEffect, useMemo, useState } from "react";
import Sidebar from "../components/Sidebar";
import Topbar from "../components/Topbar";
import { apiFetch } from "../utils/api";
import { showAlert } from "../utils/alerts";
import "../styles.css";

type CalendarEvent = {
  id: string;
  summary?: string;
  description?: string;
  start?: {
    date?: string;
    dateTime?: string;
  };
};

const timeZone = "America/Santiago";
const weekDays = ["Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado", "Domingo"];

function getMonthKey(date: Date) {
  const monthParts = new Intl.DateTimeFormat("en", {
    timeZone,
    year: "numeric",
    month: "2-digit"
  }).formatToParts(date);
  const values = Object.fromEntries(monthParts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}`;
}

function getEventDateKey(event: CalendarEvent) {
  if (event.start?.date) return event.start.date;
  if (!event.start?.dateTime) return "";

  const dateParts = new Intl.DateTimeFormat("en", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).formatToParts(new Date(event.start.dateTime));
  const values = Object.fromEntries(dateParts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

function formatEventTime(dateTime?: string) {
  if (!dateTime) return "Todo el día";
  return new Intl.DateTimeFormat("es-CL", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23"
  }).format(new Date(dateTime));
}

export default function CalendarioPage() {
  const [month, setMonth] = useState(() => getMonthKey(new Date()));
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");

    const fetchEvents = async () => {
      try {
        const response = await apiFetch(`http://localhost:3001/api/calendario/eventos?mes=${month}`);
        const responseData = await response.json();
        if (!response.ok) {
          throw new Error(responseData.error || "No se pudo cargar el calendario.");
        }
        if (active) setEvents(responseData);
      } catch (fetchError) {
        console.error("Error al cargar eventos del calendario:", fetchError);
        if (active) {
          setEvents([]);
          setError("No se pudo cargar el calendario. Revisa la configuración y los permisos de Google Calendar.");
          void showAlert("error", "No se pudo cargar el calendario. Revisa la configuración y los permisos de Google Calendar.");
        }
      } finally {
        if (active) setLoading(false);
      }
    };

    fetchEvents();
    return () => {
      active = false;
    };
  }, [month]);

  const monthDate = useMemo(() => {
    const [year, monthNumber] = month.split("-").map(Number);
    return new Date(Date.UTC(year, monthNumber - 1, 15, 12));
  }, [month]);

  const eventsByDate = useMemo(() => {
    return events.reduce<Record<string, CalendarEvent[]>>((groupedEvents, event) => {
      const dateKey = getEventDateKey(event);
      if (!dateKey.startsWith(`${month}-`)) return groupedEvents;
      groupedEvents[dateKey] = [...(groupedEvents[dateKey] || []), event];
      return groupedEvents;
    }, {});
  }, [events, month]);

  const monthLabel = new Intl.DateTimeFormat("es-CL", {
    month: "long",
    year: "numeric",
    timeZone: "UTC"
  }).format(monthDate);
  const capitalizedMonthLabel = monthLabel.charAt(0).toLocaleUpperCase("es-CL") + monthLabel.slice(1);
  const firstDayOffset = (new Date(Date.UTC(monthDate.getUTCFullYear(), monthDate.getUTCMonth(), 1)).getUTCDay() + 6) % 7;
  const daysInMonth = new Date(Date.UTC(monthDate.getUTCFullYear(), monthDate.getUTCMonth() + 1, 0)).getUTCDate();
  const cellCount = Math.ceil((firstDayOffset + daysInMonth) / 7) * 7;
  const calendarDays = Array.from({ length: cellCount }, (_, index) => {
    const day = index - firstDayOffset + 1;
    if (day < 1 || day > daysInMonth) return null;
    return day;
  });
  const visibleEventCount = Object.values(eventsByDate).reduce(
    (count, dayEvents) => count + dayEvents.length,
    0
  );

  const changeMonth = (increment: number) => {
    const nextMonth = new Date(Date.UTC(monthDate.getUTCFullYear(), monthDate.getUTCMonth() + increment, 15, 12));
    setMonth(getMonthKey(nextMonth));
  };

  return (
    <div className="dash-layout">
      <Sidebar />
      <div className="dash-main-wrapper">
        <Topbar />
        <main className="dash-workspace">
          <section className="dash-center-column">
            <div className="dash-breadcrumb">
              Reclutamiento & Selección / Procesos Vigentes / <strong>Calendario</strong>
            </div>
            <h1 className="dash-page-title">Calendario de evaluaciones</h1>
            <p style={{ color: "#666", marginBottom: "20px" }}>
              Vista de solo lectura de los eventos programados. Horario de Chile.
            </p>

            <section
              aria-label="Calendario mensual"
              style={{ background: "#fff", padding: "20px", borderRadius: "8px", border: "1px solid #ddd" }}
            >
              <header style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "18px" }}>
                <button type="button" className="dash-btn-outline" aria-label="Mes anterior" onClick={() => changeMonth(-1)}>
                  Anterior
                </button>
                <h2 style={{ margin: 0, color: "#445563" }}>{capitalizedMonthLabel}</h2>
                <button type="button" className="dash-btn-outline" aria-label="Mes siguiente" onClick={() => changeMonth(1)}>
                  Siguiente
                </button>
              </header>


              <div style={{ overflowX: "auto" }}>
                <div
                  role="grid"
                  aria-label={`Eventos de ${capitalizedMonthLabel}`}
                  style={{ minWidth: "720px", display: "grid", gridTemplateColumns: "repeat(7, minmax(0, 1fr))" }}
                >
                  {weekDays.map((day) => (
                    <div
                      key={day}
                      role="columnheader"
                      style={{ padding: "10px 6px", textAlign: "center", fontWeight: 700, color: "#445563", borderBottom: "1px solid #ddd" }}
                    >
                      {day}
                    </div>
                  ))}
                  {calendarDays.map((day, index) => {
                    if (day === null) {
                      return <div key={`empty-${index}`} aria-hidden="true" style={{ minHeight: "118px", borderBottom: "1px solid #eee", borderRight: "1px solid #eee" }} />;
                    }

                    const dateKey = `${month}-${String(day).padStart(2, "0")}`;
                    const dayEvents = eventsByDate[dateKey] || [];
                    return (
                      <div
                        key={dateKey}
                        role="gridcell"
                        aria-label={`${day} de ${capitalizedMonthLabel}`}
                        style={{ minHeight: "118px", padding: "8px", borderBottom: "1px solid #eee", borderRight: "1px solid #eee" }}
                      >
                        <strong style={{ display: "block", marginBottom: "5px", color: "#445563" }}>{day}</strong>
                        {dayEvents.map((event) => (
                          <details key={event.id} style={{ marginBottom: "5px", padding: "5px", background: "#eaf6f5", borderRadius: "4px", fontSize: "12px" }}>
                            <summary style={{ cursor: "pointer", color: "#245e61", overflowWrap: "anywhere" }}>
                              {formatEventTime(event.start?.dateTime)} · {event.summary || "Evaluación"}
                            </summary>
                            {event.description && (
                              <p style={{ margin: "6px 0 0", whiteSpace: "pre-wrap", overflowWrap: "anywhere", color: "#445563" }}>
                                {event.description}
                              </p>
                            )}
                          </details>
                        ))}
                      </div>
                    );
                  })}
                </div>
              </div>

              {!loading && !error && visibleEventCount === 0 && (
                <p style={{ margin: "18px 0 0", textAlign: "center", color: "#888" }}>
                  No hay eventos programados para este mes.
                </p>
              )}
              {loading && <p role="status" style={{ textAlign: "center", color: "#888" }}>Cargando calendario…</p>}
            </section>
          </section>
        </main>
      </div>
    </div>
  );
}
