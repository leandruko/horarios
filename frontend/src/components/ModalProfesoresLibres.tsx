'use client';

import React, { useState, useEffect, useCallback } from 'react';
import {
  X,
  Search,
  UserCheck,
  Clock,
  UserX,
  Loader2,
  Calendar,
  Building2,
  RefreshCw,
} from 'lucide-react';

interface ProfesorDisponibleFicha {
  id: number;
  nombre: string;
  tipo: string;
  jornada_laboral: string;
  horas_contrato: number;
  bloques_ese_dia: number;
  en_colegio_ese_dia: boolean;
  actividad_actual?: string | null;
  tipo_actividad?: string | null;
  sala?: string | null;
}

interface RespuestaDisponibles {
  dia: string;
  bloque: string;
  resumen: {
    disponibles_en_colegio: number;
    disponibles_sin_clases_dia: number;
    en_no_lectiva: number;
    ocupados: number;
    no_disponibles: number;
  };
  disponibles_en_colegio: ProfesorDisponibleFicha[];
  disponibles_sin_clases_dia: ProfesorDisponibleFicha[];
  en_no_lectiva: ProfesorDisponibleFicha[];
  ocupados: ProfesorDisponibleFicha[];
  no_disponibles: ProfesorDisponibleFicha[];
}

interface ModalProfesoresLibresProps {
  isOpen: boolean;
  onClose: () => void;
  apiBaseUrl?: string;
  diaInicial?: string;
  bloqueInicial?: string;
}

const DIAS = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes'];
const BLOQUES = [
  'Bloque 1 (08:00 - 08:45)',
  'Bloque 2 (08:45 - 09:30)',
  'Bloque 3 (09:50 - 10:35)',
  'Bloque 4 (10:35 - 11:20)',
  'Bloque 5 (11:40 - 12:25)',
  'Bloque 6 (12:25 - 13:10)',
  'Bloque 7 (13:55 - 14:40)',
  'Bloque 8 (14:40 - 15:25)',
  'Bloque 9 (15:25 - 16:10)',
  'Bloque 10 Tarde (16:10 - 16:55)',
  'Bloque 11 EPJA (17:00 - 18:30)',
  'Bloque 12 EPJA (18:40 - 20:10)',
  'Bloque 13 EPJA (20:20 - 21:50)',
];

export const ModalProfesoresLibres: React.FC<ModalProfesoresLibresProps> = ({
  isOpen,
  onClose,
  apiBaseUrl = '/api-backend',
  diaInicial = 'Lunes',
  bloqueInicial = BLOQUES[0],
}) => {
  const [dia, setDia] = useState<string>(diaInicial);
  const [bloque, setBloque] = useState<string>(bloqueInicial);
  const [busqueda, setBusqueda] = useState<string>('');
  const [cargando, setCargando] = useState<boolean>(false);
  const [datos, setDatos] = useState<RespuestaDisponibles | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [mostrarOcupados, setMostrarOcupados] = useState<boolean>(false);

  useEffect(() => {
    if (isOpen) {
      if (diaInicial) setDia(diaInicial);
      if (bloqueInicial) setBloque(bloqueInicial);
    }
  }, [isOpen, diaInicial, bloqueInicial]);

  const consultar = useCallback(async () => {
    setCargando(true);
    setErrorMsg(null);
    try {
      const params = new URLSearchParams({ dia, bloque });
      const res = await fetch(`${apiBaseUrl}/profesores/disponibles?${params.toString()}`);
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.detail || 'No se pudo consultar la disponibilidad docente.');
      setDatos(json);
    } catch (err: any) {
      setErrorMsg(err.message || 'Error al consultar docentes disponibles.');
    } finally {
      setCargando(false);
    }
  }, [apiBaseUrl, dia, bloque]);

  useEffect(() => {
    if (isOpen) {
      consultar();
    }
  }, [isOpen, consultar]);

  if (!isOpen) return null;

  const q = busqueda.trim().toLowerCase();
  const filtrar = (lista: ProfesorDisponibleFicha[]) =>
    q ? lista.filter((p) => p.nombre.toLowerCase().includes(q) || p.tipo.toLowerCase().includes(q)) : lista;

  const libresColegio = filtrar(datos?.disponibles_en_colegio || []);
  const enNoLectiva = filtrar(datos?.en_no_lectiva || []);
  const libresSinClases = filtrar(datos?.disponibles_sin_clases_dia || []);
  const ocupados = filtrar(datos?.ocupados || []);
  const noDisponibles = filtrar(datos?.no_disponibles || []);

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-3xl w-full max-h-[88vh] flex flex-col overflow-hidden">
        {/* Cabecera */}
        <div className="px-5 py-4 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <span className="w-9 h-9 rounded-xl bg-emerald-600 text-white flex items-center justify-center">
              <UserCheck className="w-4 h-4" />
            </span>
            <div>
              <h3 className="text-sm font-extrabold text-slate-900">
                Buscador de Reemplazo Rápido — ¿Quién está libre?
              </h3>
              <p className="text-[11px] text-slate-500">
                Encuentra al instante docentes libres o en hora no lectiva para cubrir una clase puntual
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-slate-700 p-1.5 rounded-lg hover:bg-slate-200/60 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Selectores de Día, Bloque y Búsqueda */}
        <div className="px-5 py-3.5 bg-white border-b border-slate-200 space-y-2.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-bold text-slate-500 mr-1 inline-flex items-center gap-1">
              <Calendar className="w-3.5 h-3.5" /> Día:
            </span>
            {DIAS.map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => setDia(d)}
                className={`px-3 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                  dia === d
                    ? 'bg-indigo-600 text-white shadow-xs'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                {d}
              </button>
            ))}
          </div>

          <div className="flex flex-col sm:flex-row gap-2">
            <select
              value={bloque}
              onChange={(e) => setBloque(e.target.value)}
              className="flex-1 px-3 py-2 text-xs font-semibold border border-slate-300 rounded-xl bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            >
              {BLOQUES.map((b) => (
                <option key={b} value={b}>
                  {b}
                </option>
              ))}
            </select>

            <div className="relative flex-1">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={busqueda}
                onChange={(e) => setBusqueda(e.target.value)}
                placeholder="Filtrar por nombre o tipo (Regular / PIE)..."
                className="w-full pl-8 pr-3 py-2 text-xs border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>

            <button
              type="button"
              onClick={consultar}
              disabled={cargando}
              className="inline-flex items-center justify-center gap-1 px-3 py-2 text-xs font-bold bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${cargando ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        {/* Resultados */}
        <div className="p-5 overflow-y-auto space-y-4 flex-1 text-xs">
          {cargando && (
            <div className="py-10 text-center space-y-2">
              <Loader2 className="w-6 h-6 text-indigo-600 animate-spin mx-auto" />
              <p className="text-slate-600 font-semibold">Consultando horarios del colegio...</p>
            </div>
          )}

          {!cargando && errorMsg && (
            <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800">
              {errorMsg}
            </div>
          )}

          {!cargando && datos && (
            <>
              {/* KPIs rápidos */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900">
                  <div className="text-[10px] font-bold uppercase opacity-75">Libres en colegio</div>
                  <div className="text-lg font-black">{datos.resumen.disponibles_en_colegio}</div>
                </div>
                <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900">
                  <div className="text-[10px] font-bold uppercase opacity-75">En hora no lectiva</div>
                  <div className="text-lg font-black">{datos.resumen.en_no_lectiva}</div>
                </div>
                <div className="p-2.5 rounded-xl bg-slate-100 border border-slate-200 text-slate-800">
                  <div className="text-[10px] font-bold uppercase opacity-75">Sin clases ese día</div>
                  <div className="text-lg font-black">{datos.resumen.disponibles_sin_clases_dia}</div>
                </div>
                <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-900">
                  <div className="text-[10px] font-bold uppercase opacity-75">En clases / ocupados</div>
                  <div className="text-lg font-black">{datos.resumen.ocupados}</div>
                </div>
              </div>

              {/* 1. Libres y presentes en el colegio */}
              <div className="space-y-1.5">
                <h4 className="text-[11px] font-extrabold uppercase tracking-wider text-emerald-700 flex items-center gap-1.5">
                  <UserCheck className="w-3.5 h-3.5" />
                  <span>Libres y presentes en el colegio el {dia} ({libresColegio.length})</span>
                </h4>
                {libresColegio.length === 0 ? (
                  <p className="text-[11px] text-slate-400 italic px-1">
                    Ningún docente libre que ya tenga clases hoy en este bloque.
                  </p>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {libresColegio.map((p) => (
                      <div
                        key={p.id}
                        className="p-3 rounded-xl bg-emerald-50/70 border border-emerald-200 flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <div className="font-bold text-emerald-950 truncate">{p.nombre}</div>
                          <div className="text-[10px] text-emerald-800">
                            {p.tipo} • {p.bloques_ese_dia} blq hoy • Contrato {p.horas_contrato}h
                          </div>
                        </div>
                        <span className="shrink-0 px-2 py-0.5 rounded-full bg-emerald-600 text-white text-[10px] font-bold">
                          Libre
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* 2. En hora no lectiva reubicable */}
              <div className="space-y-1.5">
                <h4 className="text-[11px] font-extrabold uppercase tracking-wider text-amber-700 flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5" />
                  <span>En hora no lectiva / reubicable ({enNoLectiva.length})</span>
                </h4>
                {enNoLectiva.length === 0 ? (
                  <p className="text-[11px] text-slate-400 italic px-1">
                    Sin docentes en hora no lectiva en este bloque.
                  </p>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {enNoLectiva.map((p) => (
                      <div
                        key={p.id}
                        className="p-3 rounded-xl bg-amber-50/70 border border-amber-200 space-y-0.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-amber-950 truncate">{p.nombre}</span>
                          <span className="shrink-0 px-1.5 py-0.5 rounded bg-amber-200/80 text-amber-900 text-[9px] font-bold">
                            No lectiva
                          </span>
                        </div>
                        <div className="text-[10px] text-amber-800 truncate">
                          Actualmente: {p.actividad_actual || p.tipo_actividad}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* 3. Libres sin clases ese día */}
              {libresSinClases.length > 0 && (
                <div className="space-y-1.5">
                  <h4 className="text-[11px] font-extrabold uppercase tracking-wider text-slate-600 flex items-center gap-1.5">
                    <Building2 className="w-3.5 h-3.5" />
                    <span>Sin clases asignadas el {dia} ({libresSinClases.length})</span>
                  </h4>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {libresSinClases.map((p) => (
                      <div
                        key={p.id}
                        className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <div className="font-semibold text-slate-800 truncate">{p.nombre}</div>
                          <div className="text-[10px] text-slate-500">
                            {p.tipo} • Jornada {p.jornada_laboral}
                          </div>
                        </div>
                        <span className="shrink-0 px-2 py-0.5 rounded-full bg-slate-200 text-slate-700 text-[10px] font-bold">
                          Día libre
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* 4. Ocupados / No disponibles (desplegable) */}
              <div className="pt-2 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setMostrarOcupados((v) => !v)}
                  className="text-[11px] font-bold text-slate-600 hover:text-slate-900 inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <UserX className="w-3.5 h-3.5 text-rose-500" />
                  <span>
                    {mostrarOcupados ? 'Ocultar' : 'Ver'} ocupados ({ocupados.length}) y no disponibles ({noDisponibles.length})
                  </span>
                </button>
                {mostrarOcupados && (
                  <div className="mt-2.5 grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                    {ocupados.map((p) => (
                      <div
                        key={`oc-${p.id}`}
                        className="p-2 rounded-lg bg-rose-50/50 border border-rose-100 text-[11px]"
                      >
                        <div className="font-bold text-slate-800 truncate">{p.nombre}</div>
                        <div className="text-[10px] text-rose-700 truncate">{p.actividad_actual}</div>
                      </div>
                    ))}
                    {noDisponibles.map((p) => (
                      <div
                        key={`nd-${p.id}`}
                        className="p-2 rounded-lg bg-slate-100 border border-slate-200 text-[11px]"
                      >
                        <div className="font-bold text-slate-600 truncate">{p.nombre}</div>
                        <div className="text-[10px] text-slate-500 truncate">{p.actividad_actual}</div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
        </div>

        {/* Pie */}
        <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 bg-slate-800 hover:bg-slate-900 text-white rounded-xl text-xs font-bold cursor-pointer"
          >
            Cerrar
          </button>
        </div>
      </div>
    </div>
  );
};

export default ModalProfesoresLibres;
