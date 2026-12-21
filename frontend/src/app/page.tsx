'use client';

import React, { useEffect, useState, useCallback, useRef } from 'react';
import toast, { Toaster } from 'react-hot-toast';
import {
  School,
  BookOpen,
  Users,
  ClipboardList,
  GraduationCap,
  Table2,
  Rocket,
  CalendarDays,
  Coffee,
  Scale,
  Sparkles,
  RefreshCw,
  Wrench,
  PanelLeftClose,
  PanelLeftOpen,
  Menu,
  X,
  ChevronUp,
  ChevronDown,
  AlertTriangle,
  Database,
  HelpCircle,
  PlayCircle,
  Cloud,
  CloudOff,
  Lock,
} from 'lucide-react';
import HorarioGrid from '../components/HorarioGrid';
import DashboardGestion, { PasoFlujo, ResumenConfigSidebar } from '../components/DashboardGestion';
import DatabaseEditor from '../components/DatabaseEditor';
import AuditoriaVentanas from '../components/AuditoriaVentanas';
import AuditoriaNormativa from '../components/AuditoriaNormativa';
import { CentroRecomendaciones } from '../components/CentroRecomendaciones';
import ModalActualizacion from '../components/ModalActualizacion';
import ModalRespaldoYDatos from '../components/ModalRespaldoYDatos';
import ModalPrecargaBasica from '../components/ModalPrecargaBasica';
import ModalSincronizacionNube, { SyncEstadoInfo } from '../components/ModalSincronizacionNube';
import CentroAyudaModal from '../components/CentroAyudaModal';
import ConfirmModal from '../components/ConfirmModal';
import { GenerarHorarioResponse } from '../types/horario';
import {
  iniciarTourCompleto,
  iniciarTourGrilla,
  iniciarTourSeccion,
  debeMostrarTourPrimeraVez,
} from '../utils/tourDriver';

// En local usa el proxy relativo /api-backend si no está definido NEXT_PUBLIC_API_BASE
const API_BASE = process.env.NEXT_PUBLIC_API_BASE || '/api-backend';

type SeccionShell =
  | 'cursos'
  | 'materias'
  | 'profesores'
  | 'cargas'
  | 'especiales'
  | 'planilla'
  | 'generar'
  | 'grilla'
  | 'ventanas'
  | 'normativa'
  | 'recomendaciones';

const SECCIONES_DASHBOARD: ReadonlySet<SeccionShell> = new Set<SeccionShell>([
  'cursos',
  'materias',
  'profesores',
  'cargas',
  'especiales',
  'generar',
]);

interface MetaSeccion {
  id: SeccionShell;
  grupo: 'Configuración' | 'Horarios' | 'Auditoría y Mejoras';
  titulo: string;
  tituloCorto: string;
  descripcion: string;
  Icon: React.ComponentType<{ className?: string }>;
  pasoNum?: number;
  opcional?: boolean;
}

const CATALOGO_SECCIONES: MetaSeccion[] = [
  {
    id: 'cursos',
    grupo: 'Configuración',
    titulo: 'Configuración de Cursos',
    tituloCorto: 'Cursos',
    descripcion: 'Define los cursos del establecimiento y sus jornadas (Parvularia, Básica, Media y EPJA).',
    Icon: School,
    pasoNum: 1,
  },
  {
    id: 'materias',
    grupo: 'Configuración',
    titulo: 'Configuración de Asignaturas',
    tituloCorto: 'Asignaturas',
    descripcion: 'Administra el catálogo de asignaturas oficiales y talleres propios del establecimiento.',
    Icon: BookOpen,
    pasoNum: 2,
  },
  {
    id: 'profesores',
    grupo: 'Configuración',
    titulo: 'Configuración de Docentes',
    tituloCorto: 'Docentes',
    descripcion: 'Gestiona profesores regulares y PIE, horas de contrato, disponibilidad y asistencia a Consejo.',
    Icon: Users,
    pasoNum: 3,
  },
  {
    id: 'cargas',
    grupo: 'Configuración',
    titulo: 'Configuración de Cargas Horarias',
    tituloCorto: 'Cargas Horarias',
    descripcion: 'Asigna cada asignatura a su curso, profesor titular y bloques de co-docencia o Aula de Recursos PIE.',
    Icon: ClipboardList,
    pasoNum: 4,
  },
  {
    id: 'especiales',
    grupo: 'Configuración',
    titulo: 'Electivos & Colaborativo PIE',
    tituloCorto: 'Electivos & PIE',
    descripcion: 'Configura bandas simultáneas de 3° y 4° Medio (2 o 3 bloques seguidos) y reuniones Decreto 170.',
    Icon: GraduationCap,
    pasoNum: 5,
    opcional: true,
  },
  {
    id: 'planilla',
    grupo: 'Configuración',
    titulo: 'Planilla Masiva (Edición Rápida)',
    tituloCorto: 'Planilla Masiva',
    descripcion: 'Edita cursos, docentes, cargas y bandas en formato planilla tipo Excel.',
    Icon: Table2,
  },
  {
    id: 'generar',
    grupo: 'Horarios',
    titulo: 'Revisar y Generar Horario',
    tituloCorto: 'Generar Horario',
    descripcion: 'Revisa el semáforo de tu configuración y ejecuta el motor de optimización.',
    Icon: Rocket,
  },
  {
    id: 'grilla',
    grupo: 'Horarios',
    titulo: 'Grilla de Horarios',
    tituloCorto: 'Grilla de Horarios',
    descripcion: 'Visualiza por curso o docente, arrastra bloques para ajustar, imprime y exporta a Excel.',
    Icon: CalendarDays,
  },
  {
    id: 'ventanas',
    grupo: 'Auditoría y Mejoras',
    titulo: 'Confort Docente & Ventanas',
    tituloCorto: 'Confort & Ventanas',
    descripcion: 'Audita y compacta ventanas horarias para mejorar la jornada de tus profesores.',
    Icon: Coffee,
  },
  {
    id: 'normativa',
    grupo: 'Auditoría y Mejoras',
    titulo: 'Normativa MINEDUC & Ley 20.903',
    tituloCorto: 'Normativa MINEDUC',
    descripcion: 'Verifica cobertura curricular, proporción 65/35, cero huecos estudiantiles y Decreto 170.',
    Icon: Scale,
  },
  {
    id: 'recomendaciones',
    grupo: 'Auditoría y Mejoras',
    titulo: 'Centro de Recomendaciones IA',
    tituloCorto: 'Recomendaciones',
    descripcion: 'Diagnóstico inteligente de oportunidades de optimización en la carga y grilla escolar.',
    Icon: Sparkles,
  },
];

const SECCION_POR_ID: Record<SeccionShell, MetaSeccion> = CATALOGO_SECCIONES.reduce(
  (acc, item) => {
    acc[item.id] = item;
    return acc;
  },
  {} as Record<SeccionShell, MetaSeccion>
);

function leerSeccionDesdeHash(): SeccionShell {
  if (typeof window === 'undefined') return 'cursos';
  const raw = window.location.hash.replace(/^#/, '') as SeccionShell;
  return raw in SECCION_POR_ID ? raw : 'cursos';
}

export default function Home() {
  const [seccion, setSeccion] = useState<SeccionShell>('cursos');
  const [sidebarColapsado, setSidebarColapsado] = useState<boolean>(false);
  const [sidebarMovilAbierto, setSidebarMovilAbierto] = useState<boolean>(false);
  const [mostrarActualizacion, setMostrarActualizacion] = useState<boolean>(false);
  const [mostrarRespaldoDatos, setMostrarRespaldoDatos] = useState<boolean>(false);
  const [mostrarPrecargaBasica, setMostrarPrecargaBasica] = useState<boolean>(false);
  const [mostrarSincronizacionNube, setMostrarSincronizacionNube] = useState<boolean>(false);
  const [mostrarAyuda, setMostrarAyuda] = useState<boolean>(false);
  const [syncEstado, setSyncEstado] = useState<SyncEstadoInfo | null>(null);
  const [syncVersionKey, setSyncVersionKey] = useState<number>(0);
  const [generandoLocalmente, setGenerandoLocalmente] = useState<boolean>(false);
  const [desbloqueandoCandado, setDesbloqueandoCandado] = useState<boolean>(false);
  const ultimaRevisionRef = useRef<number | null>(null);

  // Lanzar el tour interactivo con foco real (driver.js) automáticamente la primera vez en un PC nuevo
  useEffect(() => {
    if (!debeMostrarTourPrimeraVez()) return;
    const timer = window.setTimeout(() => {
      iniciarTourCompleto({
        expandirSidebar: () => setSidebarColapsado(false),
        irAGrilla: () => navegarA('grilla'),
      });
    }, 850);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [hayUpdateDisponible, setHayUpdateDisponible] = useState<boolean>(false);
  const [mostrarUtilidades, setMostrarUtilidades] = useState<boolean>(false);
  const [confirmDemoAbierto, setConfirmDemoAbierto] = useState<boolean>(false);

  const [resumenSidebar, setResumenSidebar] = useState<ResumenConfigSidebar | null>(null);
  const [data, setData] = useState<GenerarHorarioResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(false);

  // Sincronizar sección con el hash de la URL (#cursos, #docentes, #grilla, etc.)
  useEffect(() => {
    setSeccion(leerSeccionDesdeHash());
    const onHashChange = () => setSeccion(leerSeccionDesdeHash());
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  const navegarA = useCallback((destino: SeccionShell) => {
    setSeccion(destino);
    setSidebarMovilAbierto(false);
    setMostrarUtilidades(false);
    if (typeof window !== 'undefined') {
      if (window.location.hash !== `#${destino}`) {
        window.history.pushState(null, '', `#${destino}`);
      }
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, []);

  // Chequeo silencioso de actualizaciones al abrir la plataforma
  useEffect(() => {
    fetch(`${API_BASE}/sistema/verificar-actualizacion`)
      .then((r) => (r.ok ? r.json() : null))
      .then((info) => {
        if (info && info.hay_actualizacion) {
          setHayUpdateDisponible(true);
        }
      })
      .catch(() => {});
  }, []);

  // Cargar horario actual y conteos iniciales del sidebar al abrir
  const fetchHorarios = useCallback(async (silencioso = false) => {
    try {
      if (!silencioso) setLoading(true);
      const [resHor, resStats] = await Promise.all([
        fetch(`${API_BASE}/horarios`, { cache: 'no-store' }),
        fetch(`${API_BASE}/stats`, { cache: 'no-store' }),
      ]);
      if (resHor.ok) {
        const json: GenerarHorarioResponse = await resHor.json();
        setData(json);
      }
      if (resStats.ok) {
        const st = await resStats.json();
        setResumenSidebar((prev) => ({
          cursos: st.total_cursos ?? prev?.cursos ?? 0,
          materias: st.total_materias ?? prev?.materias ?? 0,
          profesores: st.total_profesores ?? prev?.profesores ?? 0,
          profsSobreasignados: prev?.profsSobreasignados ?? 0,
          cargas: st.total_cargas ?? prev?.cargas ?? 0,
          especiales: (st.total_bandas_electivas ?? 0) + (st.total_grupos_colaborativos ?? 0),
        }));
      }
    } catch (err: any) {
      console.warn('Backend aún no disponible o sin horario generado:', err.message);
    } finally {
      if (!silencioso) setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchHorarios();
  }, [fetchHorarios]);

  // Estado inicial de conexión (Local SQLite vs Nube Supabase)
  useEffect(() => {
    fetch(`${API_BASE}/sistema/sync-estado`)
      .then((r) => (r.ok ? r.json() : null))
      .then((st: SyncEstadoInfo | null) => {
        if (st) {
          setSyncEstado(st);
          ultimaRevisionRef.current = st.revision;
        }
      })
      .catch(() => {});
  }, []);

  // Sincronización REAL-TIME en vivo (SSE Push desde PostgreSQL LISTEN/NOTIFY + respaldo silencioso sin parpadeos)
  useEffect(() => {
    if (!syncEstado?.conectado_nube) return;
    let cancelado = false;
    let enCurso = false;

    const aplicarDeltaGrillaEnMemoria = (delta: Record<string, any> | null | undefined): boolean => {
      if (!delta || !delta.tipo) return false;
      const tipo = String(delta.tipo);
      if (tipo === 'MOVER_BLOQUE' && delta.id) {
        setData((prev) => {
          if (!prev) return prev;
          return {
            ...prev,
            horarios: prev.horarios.map((h) =>
              h.id === Number(delta.id)
                ? {
                    ...h,
                    dia: delta.dia ?? h.dia,
                    bloque: delta.bloque ?? h.bloque,
                    posicion_anterior_dia:
                      delta.posicion_anterior_dia !== undefined
                        ? delta.posicion_anterior_dia
                        : h.posicion_anterior_dia,
                    posicion_anterior_bloque:
                      delta.posicion_anterior_bloque !== undefined
                        ? delta.posicion_anterior_bloque
                        : h.posicion_anterior_bloque,
                    sala: delta.sala ?? h.sala,
                  }
                : h
            ),
          };
        });
        return true;
      }
      if (tipo === 'INTERCAMBIAR_BLOQUES' && delta.id1 && delta.id2) {
        setData((prev) => {
          if (!prev) return prev;
          return {
            ...prev,
            horarios: prev.horarios.map((h) => {
              if (h.id === Number(delta.id1)) {
                return {
                  ...h,
                  dia: delta.dia1 ?? h.dia,
                  bloque: delta.bloque1 ?? h.bloque,
                  posicion_anterior_dia: delta.posicion_anterior_dia1 ?? h.posicion_anterior_dia,
                  posicion_anterior_bloque: delta.posicion_anterior_bloque1 ?? h.posicion_anterior_bloque,
                };
              }
              if (h.id === Number(delta.id2)) {
                return {
                  ...h,
                  dia: delta.dia2 ?? h.dia,
                  bloque: delta.bloque2 ?? h.bloque,
                  posicion_anterior_dia: delta.posicion_anterior_dia2 ?? h.posicion_anterior_dia,
                  posicion_anterior_bloque: delta.posicion_anterior_bloque2 ?? h.posicion_anterior_bloque,
                };
              }
              return h;
            }),
          };
        });
        return true;
      }
      if (tipo === 'FIJAR_BLOQUE' && Array.isArray(delta.ids)) {
        const idsSet = new Set<number>(delta.ids.map((x: any) => Number(x)));
        const fijoVal = Boolean(delta.bloque_fijo);
        setData((prev) => {
          if (!prev) return prev;
          return {
            ...prev,
            horarios: prev.horarios.map((h) => (idsSet.has(h.id) ? { ...h, bloque_fijo: fijoVal } : h)),
          };
        });
        return true;
      }
      if (tipo === 'DESFIJAR_TODOS') {
        setData((prev) => {
          if (!prev) return prev;
          return {
            ...prev,
            horarios: prev.horarios.map((h) => (h.bloque_fijo ? { ...h, bloque_fijo: false } : h)),
          };
        });
        return true;
      }
      if (tipo === 'ELIMINAR_BLOQUE' && delta.id) {
        setData((prev) => {
          if (!prev) return prev;
          const filtrados = prev.horarios.filter((h) => h.id !== Number(delta.id));
          return {
            ...prev,
            total_bloques_programados: filtrados.length,
            horarios: filtrados,
          };
        });
        return true;
      }
      return false;
    };

    const aplicarEstadoEntrante = (nuevo: SyncEstadoInfo) => {
      if (cancelado || !nuevo) return;
      const revPrev = ultimaRevisionRef.current;

      if (revPrev !== null && nuevo.revision > revPrev) {
        ultimaRevisionRef.current = nuevo.revision;
        setSyncEstado(nuevo);

        const miNombre = (syncEstado.usuario_nombre || '').trim().toLowerCase();
        const autorCambio = (nuevo.ultimo_autor || '').trim().toLowerCase();
        const esOtroUsuario = !miNombre || !autorCambio || miNombre !== autorCambio;

        // 1. Si llegó un Delta exacto de la grilla, aplicarlo en 0 ms en memoria (0 consultas SQL extra!)
        const deltaAplicado = aplicarDeltaGrillaEnMemoria(nuevo.delta);

        if (!deltaAplicado) {
          const ent = nuevo.entidad || 'todo';
          if (ent === 'horarios' || ent === 'todo') {
            fetchHorarios(true);
          }
          if (esOtroUsuario && ent !== 'horarios') {
            setSyncVersionKey((k) => k + 1);
          } else if (esOtroUsuario && ent === 'todo') {
            setSyncVersionKey((k) => k + 1);
          }
        }

        if (esOtroUsuario) {
          toast(
            `${nuevo.ultimo_autor || 'Otro PC'}: ${
              nuevo.ultimo_resumen || 'Actualizó el horario'
            }`,
            { icon: '⚡', duration: 2400 }
          );
        }
      } else {
        if (nuevo.revision) ultimaRevisionRef.current = nuevo.revision;
        setSyncEstado((prev) => (prev ? { ...prev, ...nuevo } : nuevo));
      }
    };

    const revisarCambiosNube = async () => {
      if (cancelado || enCurso || (typeof document !== 'undefined' && document.hidden)) return;
      enCurso = true;
      try {
        const res = await fetch(`${API_BASE}/sistema/sync-estado`, { cache: 'no-store' });
        if (!res.ok || cancelado) return;
        const nuevo: SyncEstadoInfo = await res.json();
        aplicarEstadoEntrante(nuevo);
      } catch {
        // Red temporalmente caída; reintentará en el próximo ciclo
      } finally {
        enCurso = false;
      }
    };

    // 1. Canal Real-Time instantáneo vía Server-Sent Events (PostgreSQL LISTEN/NOTIFY)
    let eventSource: EventSource | null = null;
    if (typeof EventSource !== 'undefined') {
      try {
        eventSource = new EventSource(`${API_BASE}/sistema/sync-stream`);
        eventSource.onmessage = (ev) => {
          try {
            const payload: SyncEstadoInfo = JSON.parse(ev.data);
            aplicarEstadoEntrante(payload);
          } catch {
            // Ignorar tramas no JSON
          }
        };
      } catch {
        eventSource = null;
      }
    }

    // 2. Respaldo silencioso cada 6s (solo red de seguridad por si un firewall corta SSE) + instantáneo al enfocar
    const onFocusOrVisible = () => {
      if (typeof document === 'undefined' || !document.hidden) {
        revisarCambiosNube();
      }
    };

    const timer = window.setInterval(revisarCambiosNube, 6000);
    window.addEventListener('focus', onFocusOrVisible);
    document.addEventListener('visibilitychange', onFocusOrVisible);
    return () => {
      cancelado = true;
      if (eventSource) {
        eventSource.close();
      }
      window.clearInterval(timer);
      window.removeEventListener('focus', onFocusOrVisible);
      document.removeEventListener('visibilitychange', onFocusOrVisible);
    };
  }, [syncEstado?.conectado_nube, syncEstado?.usuario_nombre, fetchHorarios]);

  const handleResumenCambio = useCallback((nuevo: ResumenConfigSidebar) => {
    setResumenSidebar(nuevo);
  }, []);

  // Corregir conflictos automáticamente y generar horario
  const handleAutoAjustarYGenerar = async () => {
    const toastId = toast.loading('Ajustando topes automáticamente y regenerando horario...');
    try {
      setLoading(true);
      setGenerandoLocalmente(true);
      const res = await fetch(`${API_BASE}/auto-ajustar-conflictos`, { method: 'POST' });
      if (!res.ok) {
        const errorData = await res.json().catch(() => ({}));
        throw new Error(errorData.detail || 'Error al auto-ajustar conflictos.');
      }
      const json = await res.json();
      setData(json);
      toast.success(json.message || '¡Conflictos corregidos y horario generado con éxito!', {
        id: toastId,
        duration: 5500,
      });
      navegarA('grilla');
    } catch (err: any) {
      toast.error(err.message || 'Error al auto-ajustar conflictos.', { id: toastId, duration: 6000 });
    } finally {
      setGenerandoLocalmente(false);
      setLoading(false);
    }
  };

  // Pipeline integral de autoconfiguración
  const handleAutoConfigurarTodo = async () => {
    const toastId = toast.loading('Autoconfigurando colegio (horas no lectivas, topes y jornada JEC) y resolviendo horario...');
    try {
      setLoading(true);
      setGenerandoLocalmente(true);
      const res = await fetch(`${API_BASE}/auto-configurar-todo`, { method: 'POST' });
      if (!res.ok) {
        const errorData = await res.json().catch(() => ({}));
        throw new Error(errorData.detail || 'Error al autoconfigurar el colegio.');
      }
      const json = await res.json();
      setData(json);
      toast.success(json.message || '¡Colegio autoconfigurado y horario generado al 100%!', {
        id: toastId,
        duration: 5500,
      });
      navegarA('grilla');
    } catch (err: any) {
      toast.error(err.message || 'Error al autoconfigurar.', { id: toastId, duration: 6000 });
    } finally {
      setGenerandoLocalmente(false);
      setLoading(false);
    }
  };

  const mostrarToastConflicto = (msg: string) => {
    toast.custom(
      (t) => (
        <div
          className={`${
            t.visible ? 'animate-enter' : 'animate-leave'
          } max-w-lg w-full bg-rose-950 text-rose-50 border border-rose-600 rounded-2xl shadow-2xl p-4 pointer-events-auto flex flex-col gap-3`}
        >
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-1">
              <span className="font-bold text-xs uppercase tracking-wider text-rose-300 block">
                Diagnóstico de Conflictos en el Horario
              </span>
              <div className="whitespace-pre-line text-xs leading-relaxed text-rose-100 max-h-56 overflow-y-auto pr-1">
                {msg}
              </div>
            </div>
            <button
              onClick={() => toast.dismiss(t.id)}
              className="text-rose-300 hover:text-white font-bold text-xs px-2 py-1 rounded cursor-pointer"
            >
              ✕
            </button>
          </div>
          <div className="flex items-center justify-between gap-2 pt-2 border-t border-rose-800/80">
            <button
              onClick={() => {
                toast.dismiss(t.id);
                handleAutoAjustarYGenerar();
              }}
              className="px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-xs rounded-lg shadow-sm transition-all cursor-pointer"
            >
              Corregir Conflictos y Generar
            </button>
            <button
              onClick={() => toast.dismiss(t.id)}
              className="text-[11px] text-rose-300 hover:text-white font-semibold cursor-pointer"
            >
              Cerrar
            </button>
          </div>
        </div>
      ),
      { duration: 15000 }
    );
  };

  // Ejecutar el motor de optimización OR-Tools
  const handleGenerarHorario = async () => {
    const toastId = toast.loading('Calculando combinación óptima de horarios con Google OR-Tools...');
    try {
      setLoading(true);
      setGenerandoLocalmente(true);
      const res = await fetch(`${API_BASE}/generar-horario`, { method: 'POST' });
      if (!res.ok) {
        const errorData = await res.json().catch(() => ({}));
        throw new Error(errorData.detail || 'Error al ejecutar el solver de horarios.');
      }
      const json: GenerarHorarioResponse = await res.json();
      setData(json);
      toast.success(`¡Horario generado exitosamente (${json.total_bloques_programados} bloques programados)!`, {
        id: toastId,
        duration: 4500,
      });
      navegarA('grilla');
    } catch (err: any) {
      toast.dismiss(toastId);
      mostrarToastConflicto(err.message || 'Error al conectar con la API de optimización.');
    } finally {
      setGenerandoLocalmente(false);
      setLoading(false);
    }
  };

  // Optimización profunda 60 segundos
  const handleGenerarHorarioProfundo = async () => {
    const toastId = toast.loading('Iniciando exploración profunda de combinaciones (1 minuto)...');
    try {
      setLoading(true);
      setGenerandoLocalmente(true);
      const res = await fetch(`${API_BASE}/generar-horario-async?segundos=60`, { method: 'POST' });
      if (!res.ok) {
        const errJ = await res.json().catch(() => ({}));
        throw new Error(errJ.detail || 'No se pudo iniciar la optimización asíncrona.');
      }
      const { job_id } = await res.json();
      const startTime = Date.now();

      await new Promise<void>((resolve) => {
        const interval = setInterval(async () => {
          try {
            const statusRes = await fetch(`${API_BASE}/generar-horario-status/${job_id}`, {
              cache: 'no-store',
            });
            if (!statusRes.ok) return;
            const statusJson = await statusRes.json();
            const transcurridos = Math.min(60, Math.floor((Date.now() - startTime) / 1000));
            const msgProgreso =
              transcurridos >= 60
                ? 'Guardando y sincronizando el nuevo horario en la nube...'
                : `Explorando miles de combinaciones con OR-Tools... (${transcurridos}s / 60s)`;
            toast.loading(msgProgreso, { id: toastId });

            if (statusJson.estado === 'COMPLETED') {
              clearInterval(interval);
              if (statusJson.revision) {
                ultimaRevisionRef.current = statusJson.revision;
                setSyncEstado((prev) =>
                  prev ? { ...prev, revision: statusJson.revision, generando_activo: false, generando_por: null } : prev
                );
              }
              setData(statusJson.resultado);
              toast.success('¡Optimización profunda completada y sincronizada en la nube!', {
                id: toastId,
                duration: 5500,
              });
              setGenerandoLocalmente(false);
              setLoading(false);
              navegarA('grilla');
              resolve();
            } else if (statusJson.estado === 'ERROR') {
              clearInterval(interval);
              setGenerandoLocalmente(false);
              setLoading(false);
              toast.dismiss(toastId);
              mostrarToastConflicto(statusJson.error || 'Error durante la optimización.');
              resolve();
            }
          } catch {
            // Reintentar en siguiente ciclo
          }
        }, 2000);
      });
    } catch (err: any) {
      setGenerandoLocalmente(false);
      setLoading(false);
      toast.error(err.message || 'Error al conectar con el optimizador.', { id: toastId });
    }
  };

  const handleDesbloquearCandado = async () => {
    try {
      setDesbloqueandoCandado(true);
      const res = await fetch(`${API_BASE}/sistema/sync/desbloquear-generacion`, { method: 'POST' });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.detail || 'No se pudo desbloquear.');
      setSyncEstado((prev) => (prev ? { ...prev, generando_activo: false, generando_por: null } : prev));
      toast.success(json.message || 'Candado liberado.');
      fetchHorarios(true);
    } catch (err: any) {
      toast.error(err.message || 'Error al liberar el candado.');
    } finally {
      setDesbloqueandoCandado(false);
    }
  };

  const bloqueadoPorOtraGeneracion = Boolean(
    syncEstado?.conectado_nube && syncEstado?.generando_activo && !generandoLocalmente
  );

  // Cargar datos demo (protegido con confirmación desde el menú Utilidades)
  const handleSeedDemo = async () => {
    const toastId = toast.loading('Cargando datos del Colegio Demo A-Lafken...');
    try {
      setLoading(true);
      const res = await fetch(`${API_BASE}/seed-demo-data`, { method: 'POST' });
      if (!res.ok) {
        throw new Error('Error al inicializar datos de prueba en la base de datos.');
      }
      const seedResult = await res.json();
      toast.success(
        `Datos cargados: ${seedResult.profesores_creados} profesores, ${seedResult.cursos_creados} cursos y ${seedResult.cargas_creadas} cargas.`,
        { id: toastId, duration: 4500 }
      );
      const resGen = await fetch(`${API_BASE}/generar-horario`, { method: 'POST' });
      if (resGen.ok) {
        const jsonGen: GenerarHorarioResponse = await resGen.json();
        setData(jsonGen);
      }
      await fetchHorarios();
    } catch (err: any) {
      toast.error(err.message || 'Error al comunicarse con el backend.', { id: toastId, duration: 4500 });
    } finally {
      setLoading(false);
    }
  };

  const handleCompletarJecGlobal = async () => {
    setMostrarUtilidades(false);
    const toastId = toast.loading('Completando horas JEC faltantes...');
    try {
      const res = await fetch(`${API_BASE}/cursos/completar-cargas-jec`, { method: 'POST' });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.detail || 'Error al completar cargas JEC.');
      toast.success(json.message || 'Horas JEC completadas.', { id: toastId });
      await fetchHorarios();
    } catch (err: any) {
      toast.error(err.message || 'Error al completar horas JEC.', { id: toastId });
    }
  };

  const handleConfirmarDemoSidebar = () => {
    setMostrarUtilidades(false);
    setConfirmDemoAbierto(true);
  };

  const obtenerBadgeSeccion = (id: SeccionShell): { texto: string; alerta?: boolean } | null => {
    if (id === 'grilla' && data?.total_bloques_programados) {
      return { texto: String(data.total_bloques_programados) };
    }
    if (!resumenSidebar) return null;
    if (id === 'cursos') return { texto: String(resumenSidebar.cursos) };
    if (id === 'materias') return { texto: String(resumenSidebar.materias) };
    if (id === 'profesores') {
      if (resumenSidebar.profsSobreasignados > 0) {
        return { texto: `⚠ ${resumenSidebar.profsSobreasignados}`, alerta: true };
      }
      return { texto: String(resumenSidebar.profesores) };
    }
    if (id === 'cargas') return { texto: String(resumenSidebar.cargas) };
    if (id === 'especiales' && resumenSidebar.especiales > 0) {
      return { texto: String(resumenSidebar.especiales) };
    }
    return null;
  };

  const metaActual = SECCION_POR_ID[seccion];
  const gruposOrden: Array<'Configuración' | 'Horarios' | 'Auditoría y Mejoras'> = [
    'Configuración',
    'Horarios',
    'Auditoría y Mejoras',
  ];

  const renderContenidoSidebar = (compacto: boolean) => (
    <div className="flex flex-col h-full bg-white border-r border-slate-200 select-none">
      {/* Encabezado Marca / Logo */}
      <div className={`h-16 px-3.5 border-b border-slate-200 flex items-center ${compacto ? 'justify-center' : 'justify-between'} gap-2 shrink-0`}>
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-9 h-9 rounded-xl overflow-hidden bg-white border border-slate-200 shadow-2xs flex items-center justify-center shrink-0">
            <img
              src="Logo.jpg"
              alt="Logo Colegio"
              className="w-full h-full object-contain p-0.5"
              onError={(e) => {
                const target = e.currentTarget;
                target.style.display = 'none';
                if (target.parentElement) {
                  target.parentElement.innerHTML =
                    '<div class="w-full h-full bg-indigo-600 flex items-center justify-center text-white font-bold text-xs">AL</div>';
                }
              }}
            />
          </div>
          {!compacto && (
            <div className="min-w-0">
              <span className="font-extrabold text-slate-900 text-sm block leading-tight truncate">
                Colegio A-Lafken
              </span>
              <span className="text-[11px] text-slate-500 font-medium block truncate">
                Horarios Escolares
              </span>
            </div>
          )}
        </div>

        {/* Botón cerrar drawer en móvil */}
        <button
          type="button"
          onClick={() => setSidebarMovilAbierto(false)}
          className="lg:hidden p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
          aria-label="Cerrar menú"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Lista de Navegación por Grupos */}
      <nav data-tour="sidebar-nav" aria-label="Menú lateral" className="flex-1 overflow-y-auto px-2.5 py-4 space-y-5">
        {gruposOrden.map((grupo) => {
          const itemsGrupo = CATALOGO_SECCIONES.filter((s) => s.grupo === grupo);
          return (
            <div key={grupo} className="space-y-1">
              {!compacto ? (
                <div className="px-2.5 pb-1 text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
                  {grupo}
                </div>
              ) : (
                <div className="mx-2 my-1 border-t border-slate-100" />
              )}

              {itemsGrupo.map((item) => {
                const activo = seccion === item.id;
                const badge = obtenerBadgeSeccion(item.id);
                const ItemIcon = item.Icon;

                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => navegarA(item.id)}
                    title={compacto ? `${item.titulo}` : item.descripcion}
                    className={`w-full flex items-center ${
                      compacto ? 'justify-center px-2 py-2.5' : 'justify-between px-2.5 py-2'
                    } rounded-xl text-xs font-semibold transition-all cursor-pointer group ${
                      activo
                        ? 'bg-indigo-600 text-white shadow-sm'
                        : 'text-slate-700 hover:bg-slate-100 hover:text-slate-950'
                    }`}
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <ItemIcon
                        className={`w-4 h-4 shrink-0 ${
                          activo ? 'text-white' : 'text-slate-500 group-hover:text-indigo-600'
                        }`}
                      />
                      {!compacto && (
                        <span className="truncate flex items-center gap-1.5">
                          {item.pasoNum !== undefined && (
                            <span
                              className={`w-4 h-4 rounded-full text-[10px] font-extrabold inline-flex items-center justify-center shrink-0 ${
                                activo
                                  ? 'bg-white/20 text-white'
                                  : 'bg-slate-200/80 text-slate-600 group-hover:bg-slate-300/80'
                              }`}
                            >
                              {item.pasoNum}
                            </span>
                          )}
                          <span className="truncate">{item.tituloCorto}</span>
                        </span>
                      )}
                    </span>

                    {!compacto && (
                      <span className="flex items-center gap-1 shrink-0 ml-1">
                        {item.opcional && !badge && (
                          <span
                            className={`text-[9px] font-bold px-1.5 py-0.5 rounded-full ${
                              activo ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-500'
                            }`}
                          >
                            Opc.
                          </span>
                        )}
                        {badge && (
                          <span
                            className={`inline-flex items-center gap-0.5 text-[10px] font-bold px-1.5 py-0.5 rounded-full ${
                              badge.alerta
                                ? activo
                                  ? 'bg-amber-300 text-amber-950'
                                  : 'bg-amber-100 text-amber-900'
                                : activo
                                ? 'bg-white/20 text-white'
                                : 'bg-slate-100 text-slate-600'
                            }`}
                          >
                            {badge.alerta && <AlertTriangle className="w-2.5 h-2.5" />}
                            <span>{badge.texto.replace('⚠ ', '')}</span>
                          </span>
                        )}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          );
        })}
      </nav>

      {/* Pie fijo del Sidebar: Guía, Actualizaciones y Utilidades */}
      <div className="p-2.5 border-t border-slate-200 space-y-1.5 shrink-0 bg-slate-50/70">
        <button
          type="button"
          onClick={() => setMostrarAyuda(true)}
          title="Guía rápida paso a paso, trucos de la grilla, FAQ y PDF descargable"
          className={`w-full flex items-center ${
            compacto ? 'justify-center px-2 py-2' : 'justify-between px-3 py-2'
          } rounded-xl text-xs font-bold bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200 transition-all cursor-pointer`}
        >
          <span className="flex items-center gap-2">
            <HelpCircle className="w-3.5 h-3.5 shrink-0" />
            {!compacto && <span>Guía y Ayuda</span>}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setMostrarActualizacion(true)}
          title="Buscar y aplicar actualizaciones desde GitHub"
          className={`w-full flex items-center ${
            compacto ? 'justify-center px-2 py-2' : 'justify-between px-3 py-2'
          } rounded-xl text-xs font-bold transition-all cursor-pointer ${
            hayUpdateDisponible
              ? 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs'
              : 'bg-white hover:bg-slate-100 text-slate-700 border border-slate-200'
          }`}
        >
          <span className="flex items-center gap-2">
            <RefreshCw className="w-3.5 h-3.5 shrink-0" />
            {!compacto && <span>{hayUpdateDisponible ? 'Actualización lista' : 'Actualizar'}</span>}
          </span>
          {hayUpdateDisponible && (
            <span className="w-2 h-2 rounded-full bg-amber-300 animate-pulse shrink-0" />
          )}
        </button>

        <div className="relative">
          <button
            type="button"
            data-tour="btn-utilidades"
            onClick={() => setMostrarUtilidades((prev) => !prev)}
            title="Utilidades (Llenar Horas JEC / Cargar Demo)"
            className={`w-full flex items-center ${
              compacto ? 'justify-center px-2 py-2' : 'justify-between px-3 py-2'
            } rounded-xl text-xs font-semibold text-slate-600 hover:text-slate-900 hover:bg-slate-200/60 transition-all cursor-pointer`}
          >
            <span className="flex items-center gap-2">
              <Wrench className="w-3.5 h-3.5 shrink-0" />
              {!compacto && <span>Utilidades</span>}
            </span>
            {!compacto &&
              (mostrarUtilidades ? (
                <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
              ) : (
                <ChevronUp className="w-3.5 h-3.5 text-slate-400" />
              ))}
          </button>

          {mostrarUtilidades && (
            <div className="absolute bottom-full left-0 mb-2 w-64 bg-white rounded-xl shadow-xl border border-slate-200 py-1.5 z-50">
              <button
                type="button"
                onClick={() => {
                  setMostrarUtilidades(false);
                  setMostrarSincronizacionNube(true);
                }}
                className="w-full text-left px-3.5 py-2.5 hover:bg-emerald-50 text-xs transition-colors flex items-start gap-2.5 cursor-pointer"
              >
                <Cloud className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                <div>
                  <span className="font-bold text-emerald-900 block">Sincronización Nube (Supabase)</span>
                  <span className="text-[11px] text-slate-500">Trabaja el mismo horario en vivo entre 2+ PCs.</span>
                </div>
              </button>
              <div className="my-1 border-t border-slate-100" />
              <button
                type="button"
                onClick={() => {
                  setMostrarUtilidades(false);
                  setMostrarPrecargaBasica(true);
                }}
                className="w-full text-left px-3.5 py-2.5 hover:bg-indigo-50 text-xs transition-colors flex items-start gap-2.5 cursor-pointer"
              >
                <Sparkles className="w-4 h-4 text-indigo-600 shrink-0 mt-0.5" />
                <div>
                  <span className="font-bold text-indigo-900 block">Empezar desde 0 (Precarga)</span>
                  <span className="text-[11px] text-slate-500">Precarga cursos, ramos MINEDUC y docentes base.</span>
                </div>
              </button>
              <div className="my-1 border-t border-slate-100" />
              <button
                type="button"
                onClick={() => {
                  setMostrarUtilidades(false);
                  setMostrarRespaldoDatos(true);
                }}
                className="w-full text-left px-3.5 py-2.5 hover:bg-indigo-50 text-xs transition-colors flex items-start gap-2.5 cursor-pointer"
              >
                <Database className="w-4 h-4 text-indigo-700 shrink-0 mt-0.5" />
                <div>
                  <span className="font-bold text-indigo-900 block">Respaldo BD e Importar Excel</span>
                  <span className="text-[11px] text-slate-500">Descarga/restaura horarios.db o sube plantilla Excel.</span>
                </div>
              </button>
              <div className="my-1 border-t border-slate-100" />
              <button
                type="button"
                onClick={handleCompletarJecGlobal}
                disabled={loading}
                className="w-full text-left px-3.5 py-2.5 hover:bg-emerald-50 text-xs transition-colors flex items-start gap-2.5 cursor-pointer disabled:opacity-50"
              >
                <BookOpen className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                <div>
                  <span className="font-bold text-emerald-800 block">Llenar Horas JEC</span>
                  <span className="text-[11px] text-slate-500">Completa talleres JEC faltantes en los cursos.</span>
                </div>
              </button>
              <div className="my-1 border-t border-slate-100" />
              <button
                type="button"
                onClick={handleConfirmarDemoSidebar}
                disabled={loading}
                className="w-full text-left px-3.5 py-2.5 hover:bg-amber-50 text-xs transition-colors flex items-start gap-2.5 cursor-pointer disabled:opacity-50"
              >
                <School className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                <div>
                  <span className="font-bold text-slate-800 block">Cargar Colegio Demo</span>
                  <span className="text-[11px] text-slate-500">Reinicia la BD con datos de prueba.</span>
                </div>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-slate-100/80 flex">
      {/* Proveedor Global de Notificaciones React Hot Toast */}
      <Toaster
        position="top-right"
        gutter={10}
        toastOptions={{
          duration: 4000,
          style: {
            background: '#0f172a',
            color: '#f8fafc',
            borderRadius: '14px',
            padding: '12px 16px',
            fontSize: '13px',
            fontWeight: 600,
            boxShadow: '0 10px 25px -5px rgba(15, 23, 42, 0.25), 0 8px 10px -6px rgba(15, 23, 42, 0.15)',
            border: '1px solid #334155',
            maxWidth: '430px',
          },
          success: {
            iconTheme: { primary: '#10b981', secondary: '#ecfdf5' },
            style: { background: '#064e3b', color: '#ecfdf5', border: '1px solid #059669' },
          },
          error: {
            iconTheme: { primary: '#f43f5e', secondary: '#fff1f2' },
            style: { background: '#881337', color: '#fff1f2', border: '1px solid #e11d48' },
          },
          loading: {
            style: { background: '#1e1b4b', color: '#e0e7ff', border: '1px solid #4f46e5' },
          },
        }}
      />

      {/* Sidebar Escritorio (Fijo a la izquierda, colapsable) */}
      <aside
        className={`hidden lg:block shrink-0 sticky top-0 h-screen transition-all duration-200 z-30 ${
          sidebarColapsado ? 'w-16' : 'w-64'
        }`}
      >
        {renderContenidoSidebar(sidebarColapsado)}
      </aside>

      {/* Sidebar Móvil / Tablet (Drawer Deslizable) */}
      {sidebarMovilAbierto && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs"
            onClick={() => setSidebarMovilAbierto(false)}
          />
          <aside className="relative w-72 max-w-[85vw] h-full z-10 shadow-2xl">
            {renderContenidoSidebar(false)}
          </aside>
        </div>
      )}

      {/* Área Principal de Contenido (Derecha) */}
      <div className="flex-1 min-w-0 flex flex-col min-h-screen">
        {/* Barra Superior Delgada del Shell */}
        <header className="h-16 bg-white/95 backdrop-blur-xs border-b border-slate-200 sticky top-0 z-20 px-4 md:px-6 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            {/* Botón hamburguesa (móvil) */}
            <button
              type="button"
              onClick={() => setSidebarMovilAbierto(true)}
              className="lg:hidden p-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer shrink-0"
              aria-label="Abrir menú lateral"
            >
              <Menu className="w-4 h-4" />
            </button>

            {/* Botón colapsar/expandir sidebar (escritorio) */}
            <button
              type="button"
              onClick={() => setSidebarColapsado((prev) => !prev)}
              className="hidden lg:flex items-center justify-center w-8 h-8 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 cursor-pointer shrink-0 transition-colors"
              title={sidebarColapsado ? 'Expandir menú lateral' : 'Colapsar menú lateral (más espacio)'}
            >
              {sidebarColapsado ? <PanelLeftOpen className="w-4 h-4" /> : <PanelLeftClose className="w-4 h-4" />}
            </button>

            <div className="min-w-0">
              <div className="flex items-center gap-2 text-[11px] font-bold text-slate-400 leading-none">
                <span>{metaActual.grupo}</span>
                <span>/</span>
                <span className="text-indigo-600">{metaActual.tituloCorto}</span>
              </div>
              <h1 className="text-sm sm:text-base md:text-lg font-extrabold text-slate-900 tracking-tight truncate mt-0.5">
                {metaActual.titulo}
              </h1>
            </div>
          </div>

          {/* Acción Contextual Única a la Derecha */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setMostrarSincronizacionNube(true)}
              title={
                syncEstado?.conectado_nube
                  ? `Conectado en vivo a ${syncEstado.destino} (Rev. #${syncEstado.revision})`
                  : 'Modo Local (horarios.db). Haz clic para conectar Supabase y sincronizar entre PCs.'
              }
              className={`flex items-center gap-1.5 px-3 py-2 text-xs font-bold rounded-xl border transition-all cursor-pointer whitespace-nowrap ${
                syncEstado?.conectado_nube
                  ? 'bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border-emerald-300'
                  : 'bg-slate-100 hover:bg-slate-200 text-slate-700 border-slate-200'
              }`}
            >
              {syncEstado?.conectado_nube ? (
                <>
                  <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse shrink-0" />
                  <Cloud className="w-3.5 h-3.5 text-emerald-600" />
                  <span className="hidden md:inline">Nube En Vivo</span>
                </>
              ) : (
                <>
                  <CloudOff className="w-3.5 h-3.5 text-slate-500" />
                  <span className="hidden md:inline">Modo Local</span>
                </>
              )}
            </button>
            <button
              type="button"
              data-tour="btn-tour-seccion"
              onClick={() => iniciarTourSeccion(seccion)}
              title={`Iniciar recorrido interactivo de "${metaActual.tituloCorto}"`}
              className="flex items-center gap-1.5 px-3 py-2 text-xs font-bold text-indigo-800 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 rounded-xl transition-all cursor-pointer whitespace-nowrap"
            >
              <PlayCircle className="w-3.5 h-3.5 text-indigo-600" />
              <span className="hidden sm:inline">Tour</span>
            </button>
            <button
              type="button"
              data-tour="btn-ayuda-top"
              onClick={() => setMostrarAyuda(true)}
              title="Abrir Guía Rápida y Centro de Ayuda"
              className="flex items-center gap-1.5 px-3 py-2 text-xs font-bold text-slate-700 bg-slate-100 hover:bg-slate-200 border border-slate-200 rounded-xl transition-all cursor-pointer whitespace-nowrap"
            >
              <HelpCircle className="w-3.5 h-3.5 text-indigo-600" />
              <span className="hidden md:inline">¿Cómo funciona?</span>
            </button>
            {seccion !== 'generar' && seccion !== 'grilla' && (
              <button
                type="button"
                onClick={() => navegarA('generar')}
                className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-700 rounded-xl shadow-xs transition-all cursor-pointer whitespace-nowrap"
              >
                <Rocket className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Generar Horario</span>
              </button>
            )}
            {seccion !== 'grilla' && (data?.total_bloques_programados ?? 0) > 0 && (
              <button
                type="button"
                onClick={() => navegarA('grilla')}
                className="flex items-center gap-1.5 px-3 py-2 text-xs font-bold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 rounded-xl transition-all cursor-pointer whitespace-nowrap"
              >
                <CalendarDays className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Ver Grilla</span>
              </button>
            )}
          </div>
        </header>

        {/* Página Dedicada de la Sección Seleccionada (sin remount para evitar parpadeos al sincronizar) */}
        <main className="flex-1 pb-12">
          {SECCIONES_DASHBOARD.has(seccion) ? (
            <DashboardGestion
              apiBaseUrl={API_BASE}
              modoShell
              seccionActiva={seccion as PasoFlujo}
              onCambiarSeccion={(paso) => navegarA(paso)}
              onResumenCambio={handleResumenCambio}
              onAbrirModoPlanilla={() => navegarA('planilla')}
              onGenerarHorarioYVer={handleGenerarHorario}
              onGenerarHorarioProfundo={handleGenerarHorarioProfundo}
              onAutoConfigurarTodo={handleAutoConfigurarTodo}
              onSeedDemo={handleSeedDemo}
              isLoading={loading}
              syncVersion={syncVersionKey}
            />
          ) : seccion === 'planilla' ? (
            <div className="w-full p-3 md:p-5">
              <DatabaseEditor
                apiBaseUrl={API_BASE}
                onDataChange={() => fetchHorarios(true)}
                onGenerarHorario={handleGenerarHorario}
                syncVersion={syncVersionKey}
              />
            </div>
          ) : seccion === 'grilla' ? (
            <HorarioGrid
              data={data}
              isLoading={loading}
              onGenerarHorario={handleGenerarHorario}
              onGenerarHorarioProfundo={handleGenerarHorarioProfundo}
              onSeedDemo={handleSeedDemo}
              apiBaseUrl={API_BASE}
              onVerAuditoriaVentanas={() => navegarA('ventanas')}
              onVerRecomendaciones={() => navegarA('recomendaciones')}
              onNavegarSeccion={(sec) => {
                const mapa: Record<string, SeccionShell> = {
                  cursos: 'cursos',
                  materias: 'materias',
                  docentes: 'profesores',
                  profesores: 'profesores',
                  cargas: 'cargas',
                  electivos: 'especiales',
                  especiales: 'especiales',
                  horarios: 'grilla',
                  grilla: 'grilla',
                };
                navegarA(mapa[sec] || 'grilla');
              }}
              onRecargar={() => fetchHorarios(true)}
              onActualizarHorariosLocal={(updater) => {
                setData((prev) => {
                  if (!prev) return prev;
                  const nuevos = updater(prev.horarios);
                  return {
                    ...prev,
                    total_bloques_programados: nuevos.length,
                    horarios: nuevos,
                  };
                });
              }}
            />
          ) : seccion === 'ventanas' ? (
            <AuditoriaVentanas
              data={data}
              apiBaseUrl={API_BASE}
              onIrAGrilla={() => navegarA('grilla')}
              onRecargar={() => fetchHorarios(true)}
            />
          ) : seccion === 'normativa' ? (
            <AuditoriaNormativa
              apiBaseUrl={API_BASE}
              onIrAGrilla={() => navegarA('grilla')}
              syncVersion={syncVersionKey}
            />
          ) : (
            <CentroRecomendaciones
              apiBaseUrl={API_BASE}
              onIrAGrilla={() => navegarA('grilla')}
              onGenerarHorarioProfundo={handleGenerarHorarioProfundo}
              onRecargar={() => fetchHorarios(true)}
              onAbrirReemplazo={() => navegarA('grilla')}
              syncVersion={syncVersionKey}
            />
          )}
        </main>
      </div>

      {/* Bloqueo Global en Vivo cuando otro PC está generando un nuevo horario */}
      {bloqueadoPorOtraGeneracion && (
        <div className="fixed inset-0 z-[70] bg-slate-950/65 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl border border-indigo-200 max-w-md w-full p-6 text-center space-y-4">
            <div className="w-14 h-14 rounded-2xl bg-indigo-50 border border-indigo-200 mx-auto flex items-center justify-center relative">
              <Lock className="w-6 h-6 text-indigo-600" />
              <span className="absolute -top-1 -right-1 w-3.5 h-3.5 rounded-full bg-amber-400 animate-ping" />
              <span className="absolute -top-1 -right-1 w-3.5 h-3.5 rounded-full bg-amber-500" />
            </div>
            <div className="space-y-1.5">
              <h3 className="text-base font-extrabold text-slate-900">
                {syncEstado?.generando_por || 'Otro usuario'} está generando un nuevo horario
              </h3>
              <p className="text-xs text-slate-600 leading-relaxed">
                Las modificaciones en este PC están pausadas temporalmente para evitar conflictos en la base de datos.
                Apenas termine, la nueva grilla aparecerá automáticamente aquí.
              </p>
            </div>
            <div className="flex items-center justify-center gap-2 text-xs font-bold text-indigo-700 bg-indigo-50 border border-indigo-100 rounded-xl py-2.5 px-4">
              <RefreshCw className="w-4 h-4 animate-spin" />
              <span>Esperando la nueva grilla en tiempo real...</span>
            </div>
            <div className="pt-2 border-t border-slate-100">
              <button
                type="button"
                disabled={desbloqueandoCandado}
                onClick={handleDesbloquearCandado}
                className="text-[11px] font-semibold text-slate-500 hover:text-rose-600 underline cursor-pointer disabled:opacity-50"
              >
                {desbloqueandoCandado
                  ? 'Liberando candado...'
                  : '¿El otro PC se cerró inesperadamente? Desbloquear manualmente'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal de Sincronización en Vivo con Supabase */}
      <ModalSincronizacionNube
        isOpen={mostrarSincronizacionNube}
        onClose={() => setMostrarSincronizacionNube(false)}
        apiBaseUrl={API_BASE}
        syncEstado={syncEstado}
        onEstadoActualizado={async (nuevoEstado, recargarDatos) => {
          ultimaRevisionRef.current = nuevoEstado.revision;
          setSyncEstado(nuevoEstado);
          if (recargarDatos) {
            await fetchHorarios();
            setSyncVersionKey((k) => k + 1);
          }
        }}
      />

      {/* Modal de Actualización Segura desde GitHub */}
      <ModalActualizacion
        isOpen={mostrarActualizacion}
        onClose={() => setMostrarActualizacion(false)}
        apiBaseUrl={API_BASE}
      />

      {/* Modal de Respaldo / Restauración BD e Importación Masiva Excel */}
      <ModalRespaldoYDatos
        isOpen={mostrarRespaldoDatos}
        onClose={() => setMostrarRespaldoDatos(false)}
        apiBaseUrl={API_BASE}
        onDatosActualizados={async () => {
          await fetchHorarios();
          window.location.reload();
        }}
      />

      {/* Modal de Precarga Básica Modular (Empezar desde 0) */}
      <ModalPrecargaBasica
        isOpen={mostrarPrecargaBasica}
        onClose={() => setMostrarPrecargaBasica(false)}
        apiBaseUrl={API_BASE}
        onPrecargaCompletada={async () => {
          await fetchHorarios();
          window.location.reload();
        }}
      />

      {/* Centro de Ayuda y Guía Visual Interactiva */}
      <CentroAyudaModal
        isOpen={mostrarAyuda}
        onClose={() => setMostrarAyuda(false)}
        apiBaseUrl={API_BASE}
        resumen={{
          cursos: resumenSidebar?.cursos ?? 0,
          materias: resumenSidebar?.materias ?? 0,
          profesores: resumenSidebar?.profesores ?? 0,
          cargas: resumenSidebar?.cargas ?? 0,
          bloquesHorario: data?.total_bloques_programados ?? 0,
        }}
        onNavegarSeccion={(sec) => {
          const mapa: Record<string, SeccionShell> = {
            cursos: 'cursos',
            materias: 'materias',
            profesores: 'profesores',
            docentes: 'profesores',
            cargas: 'cargas',
            especiales: 'especiales',
            electivos: 'especiales',
            generar: 'generar',
            grilla: 'grilla',
          };
          navegarA(mapa[sec] || 'grilla');
        }}
        onAbrirPrecarga={() => setMostrarPrecargaBasica(true)}
        onAbrirTour={() =>
          iniciarTourCompleto({
            expandirSidebar: () => setSidebarColapsado(false),
            irAGrilla: () => navegarA('grilla'),
          })
        }
        onAbrirTourGrilla={() => iniciarTourGrilla(() => navegarA('grilla'))}
        onAbrirTourSeccion={(sec) =>
          iniciarTourSeccion(sec, (dest) => navegarA(dest as SeccionShell))
        }
      />

      {/* Modal de Confirmación para Cargar Demo */}
      <ConfirmModal
        isOpen={confirmDemoAbierto}
        titulo="Cargar Colegio Demo A-Lafken"
        mensaje="Esto reiniciará la base de datos actual con los datos de ejemplo del colegio demo (cursos, docentes, cargas y horario). ¿Deseas continuar?"
        textoConfirmar="Sí, cargar demo"
        variante="warning"
        cargando={loading}
        onCancel={() => setConfirmDemoAbierto(false)}
        onConfirm={async () => {
          setConfirmDemoAbierto(false);
          await handleSeedDemo();
        }}
      />
    </div>
  );
}
