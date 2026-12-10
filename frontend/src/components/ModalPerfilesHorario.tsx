'use client';

import React, { useState, useEffect, useCallback } from 'react';
import toast from 'react-hot-toast';
import {
  GitCompare,
  Layers,
  Loader2,
  Search,
  ArrowRight,
  Download,
  Upload,
  History,
  Tag,
  ShieldCheck,
  X,
} from 'lucide-react';
import { PerfilHorario, EstadoVersionHorario } from '../types/perfil';
import ConfirmModal from './ConfirmModal';

interface DiferenciaVersion {
  tipo_cambio: 'AGREGADO' | 'ELIMINADO' | 'MODIFICADO';
  ambito: string;
  entidad: string;
  dia: string;
  bloque: string;
  antes: string;
  despues: string;
}

interface ResultadoComparacion {
  perfil_a: {
    id: number;
    nombre: string;
    total_bloques: number;
    total_ventanas: number | null;
    score_confort: number | null;
    score_normativa: number | null;
  };
  perfil_b: {
    id: number;
    nombre: string;
    total_bloques: number;
    total_ventanas: number | null;
    score_confort: number | null;
    score_normativa: number | null;
  };
  resumen: {
    total_cambios: number;
    agregados: number;
    eliminados: number;
    modificados: number;
  };
  diferencias: DiferenciaVersion[];
}

interface ModalPerfilesHorarioProps {
  isOpen: boolean;
  onClose: () => void;
  apiBaseUrl?: string;
  onPerfilActivado: () => void | Promise<void>;
}

const BADGE_ESTADO: Record<string, string> = {
  OFICIAL: 'bg-emerald-100 text-emerald-900 border-emerald-300',
  EN_REVISION: 'bg-sky-100 text-sky-900 border-sky-300',
  BORRADOR: 'bg-slate-100 text-slate-700 border-slate-300',
  AUTO_RESPALDO: 'bg-amber-100 text-amber-900 border-amber-300',
  ARCHIVADA: 'bg-slate-200 text-slate-600 border-slate-300',
};

const LABEL_ESTADO: Record<string, string> = {
  OFICIAL: 'Oficial',
  EN_REVISION: 'En Revisión',
  BORRADOR: 'Borrador',
  AUTO_RESPALDO: 'Auto-respaldo',
  ARCHIVADA: 'Archivada',
};

function leerArchivoComoBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('No se pudo leer el archivo seleccionado.'));
    reader.readAsDataURL(file);
  });
}

export const ModalPerfilesHorario: React.FC<ModalPerfilesHorarioProps> = ({
  isOpen,
  onClose,
  apiBaseUrl = '/api-backend',
  onPerfilActivado,
}) => {
  const [perfiles, setPerfiles] = useState<PerfilHorario[]>([]);
  const [loading, setLoading] = useState<boolean>(false);
  const [guardando, setGuardando] = useState<boolean>(false);
  const [activandoId, setActivandoId] = useState<number | null>(null);
  const [perfilAEliminar, setPerfilAEliminar] = useState<PerfilHorario | null>(null);
  const [mostrarAutoRespaldos, setMostrarAutoRespaldos] = useState<boolean>(false);

  // Siguiente código SemVer sugerido
  const [siguienteVer, setSiguienteVer] = useState<{ menor: string; mayor: string }>({
    menor: 'v1.0',
    mayor: 'v2.0',
  });
  const [tipoSalto, setTipoSalto] = useState<'menor' | 'mayor'>('menor');
  const [estadoNuevo, setEstadoNuevo] = useState<EstadoVersionHorario>('BORRADOR');

  // Formulario para guardar nueva versión
  const [nombreNuevo, setNombreNuevo] = useState<string>('');
  const [notasNuevas, setNotasNuevas] = useState<string>('');

  // Importación de versión portátil (.horario.json) desde otro PC
  const [archivoImport, setArchivoImport] = useState<File | null>(null);
  const [activarAlImportar, setActivarAlImportar] = useState<boolean>(false);
  const [importando, setImportando] = useState<boolean>(false);

  // Pestaña activa y comparador de versiones
  const [pestana, setPestana] = useState<'lista' | 'compartir' | 'comparar'>('lista');
  const [perfilAId, setPerfilAId] = useState<number>(0);
  const [perfilBId, setPerfilBId] = useState<number>(0);
  const [comparando, setComparando] = useState<boolean>(false);
  const [comparacion, setComparacion] = useState<ResultadoComparacion | null>(null);
  const [filtroDiff, setFiltroDiff] = useState<string>('');
  const [soloCursosDiff, setSoloCursosDiff] = useState<boolean>(true);

  const cargarPerfiles = useCallback(async () => {
    try {
      setLoading(true);
      const [resLista, resSig] = await Promise.all([
        fetch(`${apiBaseUrl}/perfiles-horario`),
        fetch(`${apiBaseUrl}/perfiles-horario/siguiente-version`),
      ]);
      if (!resLista.ok) throw new Error('Error al cargar versiones de horarios.');
      const json: PerfilHorario[] = await resLista.json();
      setPerfiles(json);
      if (json.length > 0 && perfilAId === 0) {
        setPerfilAId(json[0].id);
        setPerfilBId(json.length > 1 ? json[1].id : 0);
      }
      if (resSig.ok) {
        const sig = await resSig.json();
        if (sig?.menor) setSiguienteVer(sig);
      }
    } catch (err: any) {
      toast.error(err.message || 'Error al conectar con el servidor.');
    } finally {
      setLoading(false);
    }
  }, [apiBaseUrl, perfilAId]);

  useEffect(() => {
    if (isOpen) {
      cargarPerfiles();
    }
  }, [isOpen, cargarPerfiles]);

  const handleGuardarActual = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nombreNuevo.trim()) {
      toast.error('Ingresa un nombre para la versión del horario.');
      return;
    }

    const codElegido = tipoSalto === 'mayor' ? siguienteVer.mayor : siguienteVer.menor;
    const toastId = toast.loading(`Guardando versión ${codElegido}...`);
    try {
      setGuardando(true);
      const res = await fetch(`${apiBaseUrl}/perfiles-horario`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          nombre: nombreNuevo.trim(),
          descripcion: notasNuevas.trim() || undefined,
          notas_cambio: notasNuevas.trim() || undefined,
          tipo_salto: tipoSalto,
          estado: estadoNuevo,
        }),
      });

      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}));
        throw new Error(errJson.detail || 'Error al guardar la versión.');
      }

      toast.success(`¡Versión ${codElegido} guardada sin sobrescribir las anteriores!`, {
        id: toastId,
        duration: 4000,
      });
      setNombreNuevo('');
      setNotasNuevas('');
      await cargarPerfiles();
      await onPerfilActivado();
    } catch (err: any) {
      toast.error(err.message || 'Error al guardar versión.', { id: toastId });
    } finally {
      setGuardando(false);
    }
  };

  const handleCambiarEstado = async (perfil: PerfilHorario, nuevoEstado: EstadoVersionHorario) => {
    try {
      const res = await fetch(`${apiBaseUrl}/perfiles-horario/${perfil.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ estado: nuevoEstado }),
      });
      if (!res.ok) throw new Error('No se pudo cambiar el estado.');
      toast.success(`Versión marcada como ${LABEL_ESTADO[nuevoEstado] || nuevoEstado}.`);
      await cargarPerfiles();
    } catch (err: any) {
      toast.error(err.message || 'Error al actualizar estado.');
    }
  };

  const handleExportarArchivo = (perfil: PerfilHorario) => {
    const url = `${apiBaseUrl}/perfiles-horario/${perfil.id}/exportar?t=${Date.now()}`;
    window.open(url, '_blank');
    toast.success(`Exportando ${perfil.codigo_version || 'v1.0'} (.horario.json) para compartir...`);
  };

  const handleImportarArchivo = async () => {
    if (!archivoImport) {
      toast.error('Selecciona primero un archivo .horario.json.');
      return;
    }
    const toastId = toast.loading('Importando versión portátil sin sobrescribir tu historial...');
    setImportando(true);
    try {
      const b64 = await leerArchivoComoBase64(archivoImport);
      const res = await fetch(`${apiBaseUrl}/perfiles-horario/importar`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contenido_base64: b64,
          activar_inmediatamente: activarAlImportar,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.detail || 'No se pudo importar el archivo.');

      toast.success(json.message || '¡Versión importada correctamente!', {
        id: toastId,
        duration: 5000,
      });
      setArchivoImport(null);
      setPestana('lista');
      await cargarPerfiles();
      if (activarAlImportar) {
        await onPerfilActivado();
      }
    } catch (err: any) {
      toast.error(err.message || 'Error al importar archivo.', { id: toastId });
    } finally {
      setImportando(false);
    }
  };

  const handleActivarPerfil = async (perfil: PerfilHorario) => {
    if (perfil.es_activo) return;

    const toastId = toast.loading(`Restaurando horario '${perfil.nombre}'...`);
    try {
      setActivandoId(perfil.id);
      const res = await fetch(`${apiBaseUrl}/perfiles-horario/${perfil.id}/activar`, {
        method: 'POST',
      });

      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}));
        throw new Error(errJson.detail || 'Error al activar el horario.');
      }

      const json = await res.json();
      toast.success(json.message || `¡Horario '${perfil.nombre}' activado exitosamente!`, {
        id: toastId,
        duration: 4500,
      });

      await cargarPerfiles();
      await onPerfilActivado();
    } catch (err: any) {
      toast.error(err.message || 'Error al activar horario.', { id: toastId });
    } finally {
      setActivandoId(null);
    }
  };

  const handleEliminarPerfil = (perfil: PerfilHorario) => {
    if (perfil.es_activo) {
      toast.error('No puedes eliminar el horario activo actualmente.');
      return;
    }
    setPerfilAEliminar(perfil);
  };

  const confirmarEliminacionPerfil = async () => {
    if (!perfilAEliminar) return;
    const perfil = perfilAEliminar;
    setPerfilAEliminar(null);

    const toastId = toast.loading('Eliminando versión...');
    try {
      const res = await fetch(`${apiBaseUrl}/perfiles-horario/${perfil.id}`, {
        method: 'DELETE',
      });
      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}));
        throw new Error(errJson.detail || 'Error al eliminar.');
      }
      toast.success('Versión eliminada correctamente.', { id: toastId });
      await cargarPerfiles();
    } catch (err: any) {
      toast.error(err.message || 'Error al eliminar versión.', { id: toastId });
    }
  };

  const handleComparar = async () => {
    if (!perfilAId) {
      toast.error('Selecciona una versión base para comparar.');
      return;
    }
    if (perfilAId === perfilBId) {
      toast.error('Elige dos versiones distintas (o compara contra el Horario Actual).');
      return;
    }
    setComparando(true);
    try {
      const res = await fetch(
        `${apiBaseUrl}/perfiles-horario/comparar?perfil_a_id=${perfilAId}&perfil_b_id=${perfilBId}`
      );
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.detail || 'Error al comparar versiones.');
      setComparacion(json);
    } catch (err: any) {
      toast.error(err.message || 'No se pudo comparar las versiones.');
    } finally {
      setComparando(false);
    }
  };

  if (!isOpen) return null;

  const autoCount = perfiles.filter((p) => p.es_automatico || p.estado === 'AUTO_RESPALDO').length;
  const perfilesVisibles = perfiles.filter((p) =>
    mostrarAutoRespaldos ? true : !(p.es_automatico || p.estado === 'AUTO_RESPALDO')
  );

  const diferenciasFiltradas = (comparacion?.diferencias || []).filter((d) => {
    if (soloCursosDiff && d.ambito !== 'CURSO' && d.ambito !== 'ELECTIVO') return false;
    if (!filtroDiff.trim()) return true;
    const q = filtroDiff.toLowerCase();
    return (
      d.entidad.toLowerCase().includes(q) ||
      d.dia.toLowerCase().includes(q) ||
      d.antes.toLowerCase().includes(q) ||
      d.despues.toLowerCase().includes(q)
    );
  });

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden">
        {/* Header Modal */}
        <div className="p-5 border-b border-slate-200 flex items-center justify-between bg-slate-50">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-slate-900 text-white flex items-center justify-center">
              <History className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Control de Versiones de Horarios (Historial y Archivos Portátiles)
              </h2>
              <p className="text-xs text-slate-500">
                Versiona cada cambio (v1.0, v1.1, v2.0), comparte versiones individuales (.horario.json) entre PCs sin sobrescribir y compara diferencias.
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 text-slate-400 hover:text-slate-600 rounded-lg hover:bg-slate-200 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Pestañas */}
        <div className="px-6 pt-3 pb-2 bg-white border-b border-slate-200 flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setPestana('lista')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
              pestana === 'lista'
                ? 'bg-indigo-600 text-white shadow-xs'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            <span>Historial de Versiones ({perfiles.length - autoCount})</span>
          </button>
          <button
            type="button"
            onClick={() => setPestana('compartir')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
              pestana === 'compartir'
                ? 'bg-emerald-600 text-white shadow-xs'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
            }`}
          >
            <Upload className="w-3.5 h-3.5" />
            <span>Importar Versión desde Otro PC (.horario.json)</span>
          </button>
          <button
            type="button"
            onClick={() => setPestana('comparar')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
              pestana === 'comparar'
                ? 'bg-indigo-600 text-white shadow-xs'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
            }`}
          >
            <GitCompare className="w-3.5 h-3.5" />
            <span>Comparar 2 Versiones</span>
          </button>
        </div>

        {/* Contenido con Scroll */}
        <div className="p-6 overflow-y-auto space-y-5 flex-1">
          {pestana === 'compartir' ? (
            <div className="space-y-4 text-xs">
              <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-950 flex items-start gap-2.5">
                <ShieldCheck className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
                <div>
                  <div className="font-extrabold text-sm">
                    Comparte versiones entre dispositivos SIN sobrescribir tu base de datos
                  </div>
                  <p className="text-[11px] text-emerald-900 mt-0.5 leading-relaxed">
                    En el otro PC, presiona el botón <strong>Exportar .json</strong> en cualquier versión de la lista. Luego sube ese archivo aquí: se agregará como una <strong>nueva versión numerada</strong> (ej. <strong>{siguienteVer.menor}</strong>) manteniendo intactas todas tus versiones anteriores.
                  </p>
                </div>
              </div>

              <div className="p-5 bg-slate-50 rounded-xl border border-slate-200 space-y-3.5">
                <label className="flex items-center gap-2.5 px-4 py-3.5 bg-white border border-dashed border-slate-300 hover:border-emerald-500 rounded-xl cursor-pointer">
                  <Upload className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span className="font-semibold text-slate-700 truncate">
                    {archivoImport ? archivoImport.name : 'Seleccionar archivo de versión (.horario.json)...'}
                  </span>
                  <input
                    type="file"
                    accept=".json"
                    className="hidden"
                    onChange={(e) => setArchivoImport(e.target.files?.[0] || null)}
                  />
                </label>

                <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={activarAlImportar}
                    onChange={(e) => setActivarAlImportar(e.target.checked)}
                    className="rounded text-emerald-600"
                  />
                  <span>Activar en pantalla inmediatamente al importar (si lo dejas desmarcado, solo se suma al historial)</span>
                </label>

                <button
                  type="button"
                  disabled={!archivoImport || importando}
                  onClick={handleImportarArchivo}
                  className="inline-flex items-center gap-2 px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-45 text-white font-extrabold rounded-xl shadow-xs cursor-pointer"
                >
                  {importando ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
                  <span>{importando ? 'Importando...' : 'Importar como Nueva Versión'}</span>
                </button>
              </div>
            </div>
          ) : pestana === 'comparar' ? (
            <div className="space-y-4 text-xs">
              <div className="p-4 bg-slate-50 rounded-xl border border-slate-200 grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
                <div className="md:col-span-5">
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">
                    Versión Base (Antes)
                  </label>
                  <select
                    value={perfilAId}
                    onChange={(e) => setPerfilAId(Number(e.target.value))}
                    className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg font-semibold"
                  >
                    {perfiles.map((p) => (
                      <option key={p.id} value={p.id}>
                        [{p.codigo_version || 'v1.0'}] {p.nombre} {p.es_activo ? '(Activa)' : ''}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="md:col-span-5">
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">
                    Comparar contra (Después)
                  </label>
                  <select
                    value={perfilBId}
                    onChange={(e) => setPerfilBId(Number(e.target.value))}
                    className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg font-semibold"
                  >
                    <option value={0}>Horario Actual (En pantalla)</option>
                    {perfiles.map((p) => (
                      <option key={p.id} value={p.id}>
                        [{p.codigo_version || 'v1.0'}] {p.nombre} {p.es_activo ? '(Activa)' : ''}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="md:col-span-2">
                  <button
                    type="button"
                    onClick={handleComparar}
                    disabled={comparando || perfiles.length === 0}
                    className="w-full py-2 px-3 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white rounded-lg font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    {comparando ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <GitCompare className="w-3.5 h-3.5" />}
                    <span>Comparar</span>
                  </button>
                </div>
              </div>

              {comparacion && (
                <div className="space-y-3">
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    <div className="p-2.5 rounded-xl bg-slate-100 border border-slate-200">
                      <div className="text-[10px] font-bold uppercase text-slate-500">Total cambios</div>
                      <div className="text-lg font-black text-slate-900">{comparacion.resumen.total_cambios}</div>
                    </div>
                    <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200">
                      <div className="text-[10px] font-bold uppercase text-amber-700">Modificados</div>
                      <div className="text-lg font-black text-amber-900">{comparacion.resumen.modificados}</div>
                    </div>
                    <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200">
                      <div className="text-[10px] font-bold uppercase text-emerald-700">Agregados</div>
                      <div className="text-lg font-black text-emerald-900">{comparacion.resumen.agregados}</div>
                    </div>
                    <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200">
                      <div className="text-[10px] font-bold uppercase text-rose-700">Eliminados</div>
                      <div className="text-lg font-black text-rose-900">{comparacion.resumen.eliminados}</div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="relative flex-1 min-w-[200px]">
                      <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={filtroDiff}
                        onChange={(e) => setFiltroDiff(e.target.value)}
                        placeholder="Filtrar por curso, día, asignatura o docente..."
                        className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-300 rounded-lg"
                      />
                    </div>
                    <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={soloCursosDiff}
                        onChange={(e) => setSoloCursosDiff(e.target.checked)}
                        className="rounded text-indigo-600"
                      />
                      <span>Solo clases de cursos y electivos</span>
                    </label>
                  </div>

                  {diferenciasFiltradas.length === 0 ? (
                    <div className="p-6 text-center bg-emerald-50 border border-emerald-200 rounded-xl text-emerald-900 font-semibold">
                      No hay diferencias con el filtro actual (ambas versiones coinciden).
                    </div>
                  ) : (
                    <div className="border border-slate-200 rounded-xl overflow-hidden max-h-[340px] overflow-y-auto">
                      <table className="w-full text-left border-collapse text-[11px]">
                        <thead className="bg-slate-100 text-slate-700 sticky top-0">
                          <tr>
                            <th className="px-3 py-2 font-bold">Curso / Docente</th>
                            <th className="px-3 py-2 font-bold">Día y Bloque</th>
                            <th className="px-3 py-2 font-bold">Antes ({comparacion.perfil_a.nombre.slice(0, 18)})</th>
                            <th className="px-3 py-2 font-bold">Después ({comparacion.perfil_b.nombre.slice(0, 18)})</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {diferenciasFiltradas.map((d, idx) => (
                            <tr key={idx} className="hover:bg-slate-50">
                              <td className="px-3 py-2 font-bold text-slate-800 whitespace-nowrap">
                                <span
                                  className={`inline-block w-2 h-2 rounded-full mr-1.5 ${
                                    d.tipo_cambio === 'AGREGADO'
                                      ? 'bg-emerald-500'
                                      : d.tipo_cambio === 'ELIMINADO'
                                      ? 'bg-rose-500'
                                      : 'bg-amber-500'
                                  }`}
                                />
                                {d.entidad}
                              </td>
                              <td className="px-3 py-2 text-slate-600 whitespace-nowrap">
                                {d.dia} · {d.bloque.split('(')[0].trim()}
                              </td>
                              <td className="px-3 py-2 text-rose-800 bg-rose-50/40">{d.antes}</td>
                              <td className="px-3 py-2 text-emerald-900 bg-emerald-50/40 font-semibold">
                                <span className="inline-flex items-center gap-1">
                                  <ArrowRight className="w-3 h-3 text-slate-400 shrink-0" />
                                  {d.despues}
                                </span>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}
            </div>
          ) : (
            <>
              {/* Formulario: Guardar Nueva Versión (Nunca sobrescribe) */}
              <form
                onSubmit={handleGuardarActual}
                className="p-4 bg-slate-50 rounded-xl border border-slate-200 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-extrabold text-slate-900 uppercase tracking-wider flex items-center gap-1.5">
                    <Tag className="w-3.5 h-3.5 text-indigo-600" />
                    <span>Guardar Horario Actual como Nueva Versión</span>
                  </span>
                  <div className="inline-flex items-center gap-1 bg-white border border-slate-200 rounded-lg p-0.5 text-[11px]">
                    <button
                      type="button"
                      onClick={() => setTipoSalto('menor')}
                      className={`px-2.5 py-1 rounded-md font-bold cursor-pointer ${
                        tipoSalto === 'menor' ? 'bg-indigo-600 text-white' : 'text-slate-600 hover:bg-slate-100'
                      }`}
                    >
                      Ajuste ({siguienteVer.menor})
                    </button>
                    <button
                      type="button"
                      onClick={() => setTipoSalto('mayor')}
                      className={`px-2.5 py-1 rounded-md font-bold cursor-pointer ${
                        tipoSalto === 'mayor' ? 'bg-indigo-600 text-white' : 'text-slate-600 hover:bg-slate-100'
                      }`}
                    >
                      Nueva Etapa ({siguienteVer.mayor})
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                  <div className="sm:col-span-6">
                    <input
                      type="text"
                      value={nombreNuevo}
                      onChange={(e) => setNombreNuevo(e.target.value)}
                      placeholder="Ej: Horario Marzo 2026 - Ajuste Electivos"
                      className="w-full text-xs bg-white border border-slate-300 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      required
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <select
                      value={estadoNuevo}
                      onChange={(e) => setEstadoNuevo(e.target.value as EstadoVersionHorario)}
                      className="w-full text-xs bg-white border border-slate-300 rounded-lg px-2.5 py-2 font-semibold text-slate-700"
                    >
                      <option value="BORRADOR">Estado: Borrador</option>
                      <option value="EN_REVISION">Estado: En Revisión</option>
                      <option value="OFICIAL">Estado: Oficial</option>
                    </select>
                  </div>
                  <div className="sm:col-span-3">
                    <button
                      type="submit"
                      disabled={guardando || !nombreNuevo.trim()}
                      className="w-full py-2 px-3 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-bold rounded-lg shadow-xs transition-all cursor-pointer"
                    >
                      {guardando ? 'Guardando...' : `Guardar ${tipoSalto === 'mayor' ? siguienteVer.mayor : siguienteVer.menor}`}
                    </button>
                  </div>
                </div>

                <input
                  type="text"
                  value={notasNuevas}
                  onChange={(e) => setNotasNuevas(e.target.value)}
                  placeholder="Notas de cambio (ej: 'Se fijó Ciencias del Ejercicio martes y jueves 13:55-16:10')"
                  className="w-full text-xs bg-white border border-slate-300 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-indigo-500 text-slate-600"
                />
              </form>

              {/* Listado de Versiones Guardadas */}
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                    Versiones Guardadas ({perfilesVisibles.length})
                  </h3>
                  <div className="flex items-center gap-3">
                    {autoCount > 0 && (
                      <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={mostrarAutoRespaldos}
                          onChange={(e) => setMostrarAutoRespaldos(e.target.checked)}
                          className="rounded text-amber-600"
                        />
                        <span>Mostrar auto-respaldos ({autoCount})</span>
                      </label>
                    )}
                    <button
                      type="button"
                      onClick={cargarPerfiles}
                      className="text-xs text-indigo-600 hover:text-indigo-800 font-semibold cursor-pointer"
                    >
                      Actualizar
                    </button>
                  </div>
                </div>

                {loading ? (
                  <div className="py-12 text-center text-xs text-slate-500">
                    <Loader2 className="w-6 h-6 text-indigo-600 animate-spin mx-auto mb-2" />
                    <p>Cargando versiones registradas...</p>
                  </div>
                ) : perfilesVisibles.length === 0 ? (
                  <div className="p-8 text-center bg-slate-50 rounded-xl border border-slate-200 text-slate-500 text-xs">
                    <p className="font-semibold text-sm">No hay versiones manuales guardadas aún.</p>
                    <p className="text-xs mt-1 text-slate-400">
                      Usa el formulario superior para guardar tu primera versión numerada (v1.0).
                    </p>
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {perfilesVisibles.map((p) => {
                      const fechaStr = new Date(p.fecha_creacion).toLocaleDateString('es-CL', {
                        day: '2-digit',
                        month: 'short',
                        year: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit',
                      });
                      const estadoKey = p.estado || (p.es_automatico ? 'AUTO_RESPALDO' : 'BORRADOR');

                      return (
                        <div
                          key={p.id}
                          className={`p-4 rounded-xl border transition-all ${
                            p.es_activo
                              ? 'border-emerald-300 bg-emerald-50/50 shadow-xs ring-1 ring-emerald-200'
                              : 'border-slate-200 bg-white hover:border-slate-300'
                          }`}
                        >
                          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                            <div className="space-y-1 min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="px-2 py-0.5 rounded-md bg-slate-900 text-white text-[10px] font-black">
                                  {p.codigo_version || 'v1.0'}
                                </span>
                                <span className="font-bold text-sm text-slate-900">{p.nombre}</span>
                                <span
                                  className={`text-[10px] font-bold px-2 py-0.5 rounded-md border ${
                                    BADGE_ESTADO[estadoKey] || BADGE_ESTADO.BORRADOR
                                  }`}
                                >
                                  {LABEL_ESTADO[estadoKey] || estadoKey}
                                </span>
                                {p.es_activo && (
                                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-emerald-700 text-white">
                                    ACTIVA
                                  </span>
                                )}
                              </div>
                              {(p.notas_cambio || p.descripcion) && (
                                <p className="text-xs text-slate-600 leading-snug">
                                  {p.notas_cambio || p.descripcion}
                                </p>
                              )}
                              <div className="text-[11px] text-slate-500 flex flex-wrap gap-x-3 gap-y-0.5 pt-0.5">
                                <span>Guardado: <strong>{fechaStr}</strong></span>
                                <span>Bloques: <strong>{p.total_bloques}</strong></span>
                                <span>Ventanas: <strong>{p.total_ventanas}</strong></span>
                                <span>Confort: <strong>{p.score_confort}%</strong></span>
                                {p.origen_version && (
                                  <span className="text-indigo-700 font-medium">• {p.origen_version}</span>
                                )}
                              </div>
                            </div>

                            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                              <select
                                value={estadoKey}
                                onChange={(e) =>
                                  handleCambiarEstado(p, e.target.value as EstadoVersionHorario)
                                }
                                title="Cambiar etiqueta de estado"
                                className="px-2 py-1.5 text-[11px] font-semibold bg-white border border-slate-200 rounded-lg text-slate-700 cursor-pointer"
                              >
                                <option value="BORRADOR">Borrador</option>
                                <option value="EN_REVISION">En Revisión</option>
                                <option value="OFICIAL">Oficial</option>
                                <option value="ARCHIVADA">Archivada</option>
                              </select>

                              <button
                                type="button"
                                onClick={() => handleExportarArchivo(p)}
                                title="Exportar esta versión como archivo portátil (.horario.json) para compartir con otro PC"
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-sky-50 hover:bg-sky-100 text-sky-900 border border-sky-200 rounded-lg text-xs font-bold cursor-pointer"
                              >
                                <Download className="w-3.5 h-3.5" />
                                <span>Exportar .json</span>
                              </button>

                              {!p.es_activo && (
                                <button
                                  type="button"
                                  onClick={() => handleActivarPerfil(p)}
                                  disabled={activandoId === p.id}
                                  className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-semibold rounded-lg shadow-xs cursor-pointer"
                                >
                                  {activandoId === p.id ? 'Cargando...' : 'Activar'}
                                </button>
                              )}

                              {!p.es_activo && (
                                <button
                                  type="button"
                                  onClick={() => handleEliminarPerfil(p)}
                                  className="px-2.5 py-1.5 text-rose-600 hover:bg-rose-50 border border-slate-200 rounded-lg text-xs font-medium cursor-pointer"
                                >
                                  Eliminar
                                </button>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </>
          )}
        </div>

        {/* Footer */}
        <div className="p-4 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
          <span>
            Cada regeneración guarda un auto-respaldo previo automáticamente para no perder cambios.
          </span>
          <button
            onClick={onClose}
            className="px-5 py-2 bg-slate-200 hover:bg-slate-300 text-slate-700 font-semibold rounded-lg transition-colors cursor-pointer"
          >
            Cerrar
          </button>
        </div>
      </div>

      <ConfirmModal
        isOpen={Boolean(perfilAEliminar)}
        titulo="Eliminar versión guardada"
        mensaje={`¿Estás seguro de eliminar permanentemente la versión "${perfilAEliminar?.codigo_version || ''} ${perfilAEliminar?.nombre || ''}"?`}
        textoConfirmar="Sí, eliminar versión"
        variante="danger"
        onCancel={() => setPerfilAEliminar(null)}
        onConfirm={confirmarEliminacionPerfil}
      />
    </div>
  );
};

export default ModalPerfilesHorario;
