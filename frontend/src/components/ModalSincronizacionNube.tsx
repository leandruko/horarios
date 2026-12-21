'use client';

import React, { useState, useEffect } from 'react';
import toast from 'react-hot-toast';
import {
  X,
  Cloud,
  CloudOff,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  UploadCloud,
  DownloadCloud,
  PlugZap,
  Unplug,
  Eye,
  EyeOff,
  UserCheck,
  Info,
  ShieldCheck,
} from 'lucide-react';

export interface SyncEstadoInfo {
  modo_bd: 'SQLITE' | 'POSTGRESQL';
  conectado_nube: boolean;
  realtime_activo?: boolean;
  destino: string;
  tiene_config_guardada: boolean;
  usuario_nombre: string;
  config_path?: string;
  revision: number;
  ultimo_cambio_en?: string | null;
  ultimo_autor?: string;
  ultimo_resumen?: string;
  entidad?: string;
  delta?: Record<string, any> | null;
  generando_activo?: boolean;
  generando_por?: string | null;
  generando_desde?: string | null;
}

interface PruebaConexionResult {
  ok: boolean;
  destino: string;
  tiene_datos: boolean;
  conteos: {
    cursos: number;
    profesores: number;
    cargas: number;
    horarios: number;
  };
  mensaje: string;
}

interface ModalSincronizacionNubeProps {
  isOpen: boolean;
  onClose: () => void;
  apiBaseUrl: string;
  syncEstado: SyncEstadoInfo | null;
  onEstadoActualizado: (nuevoEstado: SyncEstadoInfo, recargarDatos?: boolean) => void;
}

const STORAGE_USER_KEY = 'horarios_alafken_usuario_nombre';

function formatearFechaCorta(iso?: string | null): string {
  if (!iso) return '—';
  try {
    const fecha = new Date(iso.endsWith('Z') ? iso : `${iso}Z`);
    if (Number.isNaN(fecha.getTime())) return iso;
    return fecha.toLocaleString('es-CL', {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  } catch {
    return iso;
  }
}

export default function ModalSincronizacionNube({
  isOpen,
  onClose,
  apiBaseUrl,
  syncEstado,
  onEstadoActualizado,
}: ModalSincronizacionNubeProps) {
  const [databaseUrl, setDatabaseUrl] = useState<string>('');
  const [mostrarUri, setMostrarUri] = useState<boolean>(false);
  const [usuarioNombre, setUsuarioNombre] = useState<string>('');
  const [reemplazarNube, setReemplazarNube] = useState<boolean>(false);
  const [guardarCopiaAlDesconectar, setGuardarCopiaAlDesconectar] = useState<boolean>(true);
  const [pruebaResultado, setPruebaResultado] = useState<PruebaConexionResult | null>(null);
  const [mostrarGuia, setMostrarGuia] = useState<boolean>(false);

  const [probando, setProbando] = useState<boolean>(false);
  const [migrando, setMigrando] = useState<boolean>(false);
  const [conectando, setConectando] = useState<boolean>(false);
  const [respaldando, setRespaldando] = useState<boolean>(false);
  const [desconectando, setDesconectando] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setErrorMsg(null);
    const guardadoLocal =
      typeof window !== 'undefined' ? window.localStorage.getItem(STORAGE_USER_KEY) || '' : '';
    setUsuarioNombre(syncEstado?.usuario_nombre || guardadoLocal || '');
  }, [isOpen, syncEstado?.usuario_nombre]);

  if (!isOpen) return null;

  const ocupado = probando || migrando || conectando || respaldando || desconectando;
  const conectadoNube = Boolean(syncEstado?.conectado_nube);

  const refrescarEstadoDesdeBackend = async (recargarDatos = false) => {
    try {
      const r = await fetch(`${apiBaseUrl}/sistema/sync-estado`);
      if (r.ok) {
        const st: SyncEstadoInfo = await r.json();
        onEstadoActualizado(st, recargarDatos);
      }
    } catch {
      // Silencioso
    }
  };

  const handleProbarConexion = async () => {
    const uri = databaseUrl.trim();
    if (!uri) {
      setErrorMsg('Pega primero tu URI de Supabase (Session Pooler, puerto 5432).');
      return;
    }
    setErrorMsg(null);
    setPruebaResultado(null);
    setProbando(true);
    try {
      const res = await fetch(`${apiBaseUrl}/sistema/nube/probar`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ database_url: uri }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (res.status === 404) {
          throw new Error(
            'Tu ejecutable es una versión anterior sin soporte Supabase. Actualiza la carpeta con el nuevo Horarios_ALafken_Portable.zip.'
          );
        }
        throw new Error(json.detail || 'No se pudo conectar con Supabase.');
      }
      setPruebaResultado(json);
      setReemplazarNube(false);
      toast.success('¡Conexión exitosa con Supabase PostgreSQL!');
    } catch (err: any) {
      setErrorMsg(err.message || 'Error al probar conexión con Supabase.');
    } finally {
      setProbando(false);
    }
  };

  const handleMigrarLocalANube = async () => {
    const uri = databaseUrl.trim();
    if (!uri) {
      setErrorMsg('Pega la URI de Supabase antes de subir tu horarios.db local.');
      return;
    }
    setErrorMsg(null);
    setMigrando(true);
    const toastId = toast.loading('Subiendo cursos, docentes, cargas y horarios a Supabase...');
    try {
      const res = await fetch(`${apiBaseUrl}/sistema/nube/migrar`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          database_url: uri,
          reemplazar_nube: reemplazarNube,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(json.detail || 'No se pudo migrar la base de datos a Supabase.');
      }
      toast.success(json.message || '¡Datos subidos a Supabase exitosamente!', {
        id: toastId,
        duration: 6000,
      });
      // Re-evaluar conteos en Supabase
      setPruebaResultado({
        ok: true,
        destino: json.destino || pruebaResultado?.destino || 'Supabase',
        tiene_datos: true,
        conteos: {
          cursos: json.conteos?.cursos ?? 0,
          profesores: json.conteos?.profesores ?? 0,
          cargas: json.conteos?.cargas_academicas ?? 0,
          horarios: json.conteos?.horarios_generados ?? 0,
        },
        mensaje: json.message || 'Datos migrados correctamente a Supabase.',
      });
    } catch (err: any) {
      toast.error(err.message || 'Error al migrar a Supabase.', { id: toastId, duration: 6500 });
      setErrorMsg(err.message || 'Error al migrar a Supabase.');
    } finally {
      setMigrando(false);
    }
  };

  const handleConectarEnVivo = async (usarGuardada = false) => {
    const uri = usarGuardada ? '' : databaseUrl.trim();
    if (!usarGuardada && !uri) {
      setErrorMsg('Pega tu URI de Supabase (Session Pooler) para conectar.');
      return;
    }
    const nombreLimpio = usuarioNombre.trim() || 'Equipo Horarios';
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(STORAGE_USER_KEY, nombreLimpio);
    }

    setErrorMsg(null);
    setConectando(true);
    const toastId = toast.loading('Conectando a la base de datos compartida en Supabase...');
    try {
      const res = await fetch(`${apiBaseUrl}/sistema/nube/conectar`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          database_url: uri,
          usuario_nombre: nombreLimpio,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(json.detail || 'No se pudo activar el Modo Nube.');
      }
      toast.success(json.message || '¡Modo Nube activado en vivo!', {
        id: toastId,
        duration: 5000,
      });
      await refrescarEstadoDesdeBackend(true);
      onClose();
    } catch (err: any) {
      toast.error(err.message || 'Error al conectar a Supabase.', { id: toastId, duration: 6000 });
      setErrorMsg(err.message || 'Error al conectar a Supabase.');
    } finally {
      setConectando(false);
    }
  };

  const handleRespaldarLocal = async () => {
    setErrorMsg(null);
    setRespaldando(true);
    const toastId = toast.loading('Guardando copia offline desde Supabase en horarios.db...');
    try {
      const res = await fetch(`${apiBaseUrl}/sistema/nube/respaldar-local`, {
        method: 'POST',
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(json.detail || 'No se pudo respaldar en horarios.db.');
      }
      toast.success(json.message || 'Copia local actualizada en horarios.db.', {
        id: toastId,
        duration: 5000,
      });
    } catch (err: any) {
      toast.error(err.message || 'Error al respaldar localmente.', { id: toastId });
      setErrorMsg(err.message || 'Error al respaldar localmente.');
    } finally {
      setRespaldando(false);
    }
  };

  const handleDesconectar = async () => {
    setErrorMsg(null);
    setDesconectando(true);
    const toastId = toast.loading(
      guardarCopiaAlDesconectar
        ? 'Guardando copia local y cambiando a Modo Local...'
        : 'Cambiando a Modo Local (horarios.db)...'
    );
    try {
      const res = await fetch(`${apiBaseUrl}/sistema/nube/desconectar`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          guardar_copia_local: guardarCopiaAlDesconectar,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(json.detail || 'No se pudo volver a Modo Local.');
      }
      toast.success(json.message || 'Modo Local activado.', { id: toastId, duration: 5000 });
      await refrescarEstadoDesdeBackend(true);
      onClose();
    } catch (err: any) {
      toast.error(err.message || 'Error al desconectar de la nube.', { id: toastId });
      setErrorMsg(err.message || 'Error al desconectar de la nube.');
    } finally {
      setDesconectando(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-3 sm:p-4">
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-2xl max-h-[92vh] flex flex-col overflow-hidden">
        {/* Encabezado */}
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3 bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 text-white">
          <div className="flex items-center gap-3 min-w-0">
            <div
              className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                conectadoNube ? 'bg-emerald-500/20 text-emerald-300' : 'bg-white/10 text-indigo-200'
              }`}
            >
              {conectadoNube ? <Cloud className="w-5 h-5" /> : <CloudOff className="w-5 h-5" />}
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-extrabold tracking-tight truncate">
                Sincronización en Vivo (Nube Supabase)
              </h2>
              <p className="text-xs text-slate-300 truncate">
                Trabaja el mismo horario entre 2 o más PCs (colegio o casa) sin pagar servidor.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={ocupado}
            className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
            aria-label="Cerrar"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Cuerpo */}
        <div className="p-5 overflow-y-auto space-y-4">
          {/* Banner de Estado Actual */}
          <div
            className={`rounded-xl p-4 border ${
              conectadoNube
                ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
                : 'bg-slate-50 border-slate-200 text-slate-800'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span
                  className={`w-2.5 h-2.5 rounded-full ${
                    conectadoNube ? 'bg-emerald-500 animate-pulse' : 'bg-slate-400'
                  }`}
                />
                <span className="text-xs font-extrabold uppercase tracking-wider">
                  {conectadoNube ? 'Conectado a Nube Supabase (En Vivo)' : 'Modo Local (Solo este PC)'}
                </span>
              </div>
              {syncEstado && (
                <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-white/80 border border-slate-200 text-slate-700">
                  Rev. #{syncEstado.revision}
                </span>
              )}
            </div>
            <p className="text-xs mt-1.5 font-mono break-all opacity-90">
              Destino: {syncEstado?.destino || 'horarios.db (Local)'}
            </p>
            {syncEstado?.ultimo_resumen && (
              <p className="text-[11px] mt-1.5 opacity-80">
                Último cambio: <strong>{syncEstado.ultimo_autor || 'Sistema'}</strong> —{' '}
                {syncEstado.ultimo_resumen} ({formatearFechaCorta(syncEstado.ultimo_cambio_en)})
              </p>
            )}
          </div>

          {/* Nombre de este PC / Usuario */}
          <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-2">
            <label className="flex items-center gap-1.5 text-xs font-bold text-slate-800">
              <UserCheck className="w-4 h-4 text-indigo-600" />
              Nombre o rol de este PC (visible para el otro usuario al sincronizar)
            </label>
            <input
              type="text"
              value={usuarioNombre}
              onChange={(e) => setUsuarioNombre(e.target.value)}
              placeholder="Ej: UTP, Dirección, Coordinación, Casa..."
              className="w-full px-3 py-2 text-xs font-semibold text-slate-900 bg-slate-50 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          {errorMsg && (
            <div className="rounded-xl bg-rose-50 border border-rose-200 p-3.5 text-xs text-rose-900 flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <div className="leading-relaxed whitespace-pre-line">{errorMsg}</div>
            </div>
          )}

          {conectadoNube ? (
            /* ================= CONTROLES CUANDO YA ESTÁ CONECTADO A LA NUBE ================= */
            <div className="space-y-4">
              <div className="rounded-xl bg-indigo-50/70 border border-indigo-200 p-4 text-xs text-indigo-950 space-y-1.5">
                <div className="font-extrabold flex items-center gap-1.5 text-indigo-900">
                  <ShieldCheck className="w-4 h-4 text-indigo-600" />
                  {syncEstado?.realtime_activo
                    ? 'Sincronización Real-Time Instantánea activa (Push PostgreSQL)'
                    : 'Sincronización automática en vivo activa (sin parpadeos)'}
                </div>
                <p className="leading-relaxed">
                  Todo lo que edites aquí (cursos, docentes, cargas, bloques movidos o versiones) se
                  guarda directo en Supabase y aparece automáticamente en el otro PC.
                </p>
                <p className="text-[11px] text-indigo-800">
                  <strong>Para sumar un 2° PC:</strong> abre este mismo programa en el otro equipo,
                  entra a <em>Nube</em>, pega la misma URI de Supabase y presiona{' '}
                  <strong>Conectar en Vivo</strong> (sin volver a migrar).
                </p>
              </div>

              {/* Actualizar nombre sin desconectar */}
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={ocupado}
                  onClick={() => handleConectarEnVivo(true)}
                  className="px-3.5 py-2 text-xs font-bold text-indigo-800 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 rounded-xl flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${conectando ? 'animate-spin' : ''}`} />
                  Guardar nombre / Refrescar conexión
                </button>
                <button
                  type="button"
                  disabled={ocupado}
                  onClick={handleRespaldarLocal}
                  className="px-3.5 py-2 text-xs font-bold text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-xl flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <DownloadCloud className="w-3.5 h-3.5" />
                  {respaldando ? 'Respaldando...' : 'Guardar copia offline (horarios.db)'}
                </button>
              </div>

              {/* Desconectar */}
              <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-4 space-y-3">
                <div className="text-xs font-bold text-amber-950">
                  ¿Necesitas trabajar sin internet o volver al archivo local?
                </div>
                <label className="flex items-center gap-2 text-xs text-amber-900 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={guardarCopiaAlDesconectar}
                    onChange={(e) => setGuardarCopiaAlDesconectar(e.target.checked)}
                    className="rounded border-amber-400 text-indigo-600 focus:ring-indigo-500"
                  />
                  Guardar una copia actualizada de la nube en mi <code>horarios.db</code> local antes
                  de desconectar (recomendado)
                </label>
                <button
                  type="button"
                  disabled={ocupado}
                  onClick={handleDesconectar}
                  className="px-4 py-2 text-xs font-bold text-white bg-amber-600 hover:bg-amber-700 rounded-xl flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <Unplug className="w-3.5 h-3.5" />
                  {desconectando ? 'Desconectando...' : 'Desconectar y volver a Modo Local'}
                </button>
              </div>
            </div>
          ) : (
            /* ================= ASISTENTE DE CONFIGURACIÓN SUPABASE (MODO LOCAL) ================= */
            <div className="space-y-4">
              {syncEstado?.tiene_config_guardada && (
                <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3.5 flex flex-wrap items-center justify-between gap-3">
                  <div className="text-xs text-emerald-950">
                    <strong className="block">Ya tienes una URI de Supabase guardada en este PC</strong>
                    <span className="text-[11px] text-emerald-800">
                      Puedes reconectarte en 1 clic sin pegarla de nuevo.
                    </span>
                  </div>
                  <button
                    type="button"
                    disabled={ocupado}
                    onClick={() => handleConectarEnVivo(true)}
                    className="px-3.5 py-2 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl flex items-center gap-1.5 cursor-pointer disabled:opacity-50 shrink-0"
                  >
                    <PlugZap className="w-3.5 h-3.5" />
                    {conectando ? 'Conectando...' : 'Reconectar a Supabase'}
                  </button>
                </div>
              )}

              {/* Campo URI */}
              <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-bold text-slate-800">
                    URI de conexión Supabase (Session Pooler — puerto 5432)
                  </label>
                  <button
                    type="button"
                    onClick={() => setMostrarGuia((prev) => !prev)}
                    className="text-[11px] font-bold text-indigo-600 hover:text-indigo-800 flex items-center gap-1 cursor-pointer"
                  >
                    <Info className="w-3.5 h-3.5" />
                    {mostrarGuia ? 'Ocultar guía' : '¿Dónde la obtengo?'}
                  </button>
                </div>

                {mostrarGuia && (
                  <ol className="text-[11px] text-slate-700 bg-indigo-50/60 border border-indigo-100 rounded-lg p-3 space-y-1 list-decimal list-inside leading-relaxed">
                    <li>
                      Crea una cuenta gratis en <strong>supabase.com</strong> y crea un proyecto
                      (región recomendada: South America / São Paulo).
                    </li>
                    <li>
                      Haz clic en el botón superior <strong>Connect</strong> → pestaña{' '}
                      <strong>Connection String</strong> → elige Method:{' '}
                      <strong>Session pooler</strong> (puerto <strong>5432</strong>, compatible con
                      IPv4 en Windows).
                    </li>
                    <li>
                      Copia la URI, reemplaza <code>[YOUR-PASSWORD]</code> por tu clave de base de
                      datos y pégala abajo.
                    </li>
                  </ol>
                )}

                <div className="relative">
                  <input
                    type={mostrarUri ? 'text' : 'password'}
                    value={databaseUrl}
                    onChange={(e) => {
                      setDatabaseUrl(e.target.value);
                      setPruebaResultado(null);
                    }}
                    placeholder="postgresql://postgres.xxxxx:TU_CLAVE@aws-0-sa-east-1.pooler.supabase.com:5432/postgres"
                    className="w-full pr-10 pl-3 py-2.5 text-xs font-mono text-slate-900 bg-slate-50 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                  <button
                    type="button"
                    onClick={() => setMostrarUri((v) => !v)}
                    title={mostrarUri ? 'Ocultar URI' : 'Mostrar URI'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-800 cursor-pointer"
                  >
                    {mostrarUri ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>

                {/* Paso 1: Probar */}
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    disabled={ocupado || !databaseUrl.trim()}
                    onClick={handleProbarConexion}
                    className="px-3.5 py-2 text-xs font-bold text-slate-800 bg-slate-100 hover:bg-slate-200 border border-slate-300 rounded-xl flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${probando ? 'animate-spin' : ''}`} />
                    {probando ? 'Probando...' : '1. Probar conexión'}
                  </button>

                  <button
                    type="button"
                    disabled={ocupado || !databaseUrl.trim()}
                    onClick={() => handleConectarEnVivo(false)}
                    className="px-4 py-2 text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-700 rounded-xl shadow-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <PlugZap className="w-3.5 h-3.5" />
                    {conectando ? 'Conectando...' : 'Conectar y Activar en Vivo'}
                  </button>
                </div>
              </div>

              {/* Resultado de prueba + Migración segura */}
              {pruebaResultado && (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 space-y-3">
                  <div className="flex items-start gap-2 text-xs text-emerald-950">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                    <div className="space-y-1">
                      <p className="font-bold">{pruebaResultado.mensaje}</p>
                      {pruebaResultado.tiene_datos ? (
                        <p className="text-[11px] text-emerald-900">
                          <strong>¿Eres el 2° PC?</strong> No necesitas migrar: haz clic directo en{' '}
                          <strong>Conectar y Activar en Vivo</strong> arriba para ver el horario
                          compartido al instante.
                        </p>
                      ) : (
                        <p className="text-[11px] text-emerald-900">
                          <strong>¿Eres el 1° PC (dueño del horario actual)?</strong> Sube ahora tu{' '}
                          <code>horarios.db</code> a Supabase y luego haz clic en{' '}
                          <strong>Conectar y Activar en Vivo</strong>.
                        </p>
                      )}
                    </div>
                  </div>

                  {pruebaResultado.tiene_datos && (
                    <label className="flex items-center gap-2 text-[11px] font-semibold text-amber-900 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={reemplazarNube}
                        onChange={(e) => setReemplazarNube(e.target.checked)}
                        className="rounded border-amber-400 text-amber-600 focus:ring-amber-500"
                      />
                      Reemplazar los datos existentes en Supabase con mi archivo horarios.db local
                    </label>
                  )}

                  <button
                    type="button"
                    disabled={ocupado || (pruebaResultado.tiene_datos && !reemplazarNube)}
                    onClick={handleMigrarLocalANube}
                    className="px-4 py-2 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <UploadCloud className="w-4 h-4" />
                    {migrando
                      ? 'Subiendo horarios.db a Supabase...'
                      : '2. Subir mi horarios.db actual a Supabase'}
                  </button>
                </div>
              )}

              <p className="text-[11px] text-slate-500 leading-relaxed">
                <strong>Seguridad y persistencia:</strong> Tu URI se guarda localmente en{' '}
                <code>cloud_config.json</code> y en tu perfil de Windows (<code>%APPDATA%</code>),
                así no tendrás que volver a pegarla incluso al actualizar el programa.
              </p>
            </div>
          )}
        </div>

        {/* Pie */}
        <div className="px-5 py-3 border-t border-slate-200 bg-slate-50 flex items-center justify-end">
          <button
            type="button"
            onClick={onClose}
            disabled={ocupado}
            className="px-4 py-2 text-xs font-bold text-slate-700 bg-white hover:bg-slate-100 border border-slate-300 rounded-xl cursor-pointer"
          >
            Cerrar
          </button>
        </div>
      </div>
    </div>
  );
}
