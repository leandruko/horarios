'use client';

import React, { useState } from 'react';
import toast from 'react-hot-toast';
import {
  X,
  Database,
  Download,
  Upload,
  FileSpreadsheet,
  ShieldCheck,
  AlertTriangle,
  CheckCircle2,
  Loader2,
  Eye,
} from 'lucide-react';
import ConfirmModal from './ConfirmModal';

interface ModalRespaldoYDatosProps {
  isOpen: boolean;
  onClose: () => void;
  apiBaseUrl?: string;
  onDatosActualizados?: () => void | Promise<void>;
}

interface ResultadoImportExcel {
  status: string;
  solo_simular: boolean;
  resumen: {
    docentes_creados: number;
    docentes_actualizados: number;
    cursos_creados: number;
    materias_creadas: number;
    cargas_creadas: number;
    cargas_actualizadas: number;
  };
  advertencias: string[];
  vista_previa: string[];
  mensaje: string;
}

function leerArchivoComoBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('No se pudo leer el archivo seleccionado.'));
    reader.readAsDataURL(file);
  });
}

export const ModalRespaldoYDatos: React.FC<ModalRespaldoYDatosProps> = ({
  isOpen,
  onClose,
  apiBaseUrl = '/api-backend',
  onDatosActualizados,
}) => {
  const [pestana, setPestana] = useState<'respaldo' | 'importar'>('respaldo');

  // Estados Respaldo / Restauración BD
  const [archivoDb, setArchivoDb] = useState<File | null>(null);
  const [restaurandoDb, setRestaurandoDb] = useState<boolean>(false);
  const [confirmRestaurar, setConfirmRestaurar] = useState<boolean>(false);

  // Estados Importación Masiva Excel
  const [archivoExcel, setArchivoExcel] = useState<File | null>(null);
  const [procesandoExcel, setProcesandoExcel] = useState<boolean>(false);
  const [simulacionExcel, setSimulacionExcel] = useState<ResultadoImportExcel | null>(null);

  if (!isOpen) return null;

  const handleDescargarBd = () => {
    const url = `${apiBaseUrl}/sistema/descargar-bd?t=${Date.now()}`;
    window.open(url, '_blank');
    toast.success('Descargando copia de seguridad horarios.db...');
  };

  const ejecutarRestauracionDb = async () => {
    if (!archivoDb) return;
    setConfirmRestaurar(false);
    const toastId = toast.loading('Validando y restaurando horarios.db...');
    setRestaurandoDb(true);
    try {
      const b64 = await leerArchivoComoBase64(archivoDb);
      const res = await fetch(`${apiBaseUrl}/sistema/restaurar-bd`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          filename: archivoDb.name,
          contenido_base64: b64,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.detail || 'No se pudo restaurar la base de datos.');
      toast.success(json.message || 'Base de datos restaurada con éxito.', {
        id: toastId,
        duration: 5000,
      });
      setArchivoDb(null);
      if (onDatosActualizados) await onDatosActualizados();
      onClose();
    } catch (err: any) {
      toast.error(err.message || 'Error al restaurar horarios.db.', { id: toastId });
    } finally {
      setRestaurandoDb(false);
    }
  };

  const handleDescargarPlantilla = (incluirActuales: boolean) => {
    const url = `${apiBaseUrl}/sistema/plantilla-excel?incluir_actuales=${incluirActuales ? 'true' : 'false'}&t=${Date.now()}`;
    window.open(url, '_blank');
    toast.success(
      incluirActuales
        ? 'Descargando plantilla Excel con los datos actuales...'
        : 'Descargando plantilla Excel de ejemplo...'
    );
  };

  const handleProcesarExcel = async (soloSimular: boolean) => {
    if (!archivoExcel) {
      toast.error('Selecciona primero un archivo Excel (.xlsx).');
      return;
    }
    const toastId = toast.loading(
      soloSimular ? 'Analizando archivo Excel (simulación)...' : 'Importando docentes y cargas a la base de datos...'
    );
    setProcesandoExcel(true);
    try {
      const b64 = await leerArchivoComoBase64(archivoExcel);
      const res = await fetch(`${apiBaseUrl}/sistema/importar-excel`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          filename: archivoExcel.name,
          contenido_base64: b64,
          solo_simular: soloSimular,
        }),
      });
      const json: ResultadoImportExcel = await res.json().catch(() => ({} as any));
      if (!res.ok) throw new Error((json as any).detail || 'No se pudo procesar el archivo Excel.');

      setSimulacionExcel(json);
      if (soloSimular) {
        toast.success('Simulación lista. Revisa el resumen y confirma para importar.', { id: toastId });
      } else {
        toast.success(json.mensaje || 'Importación completada con éxito.', {
          id: toastId,
          duration: 5000,
        });
        setArchivoExcel(null);
        if (onDatosActualizados) await onDatosActualizados();
      }
    } catch (err: any) {
      toast.error(err.message || 'Error al procesar Excel.', { id: toastId });
    } finally {
      setProcesandoExcel(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-2xl w-full max-h-[90vh] flex flex-col overflow-hidden">
        {/* Cabecera */}
        <div className="px-5 py-4 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <span className="w-9 h-9 rounded-xl bg-slate-900 text-white flex items-center justify-center">
              <Database className="w-4 h-4" />
            </span>
            <div>
              <h3 className="text-sm font-extrabold text-slate-900">
                Respaldo de Base de Datos e Importación Masiva
              </h3>
              <p className="text-[11px] text-slate-500">
                Descarga o restaura horarios.db con 1 clic, o carga docentes y asignaturas desde Excel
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

        {/* Pestañas */}
        <div className="px-5 pt-3 pb-2 bg-white border-b border-slate-200 flex items-center gap-2">
          <button
            type="button"
            onClick={() => setPestana('respaldo')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
              pestana === 'respaldo'
                ? 'bg-indigo-600 text-white shadow-xs'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
            }`}
          >
            <Database className="w-3.5 h-3.5" />
            <span>Respaldar / Restaurar horarios.db</span>
          </button>
          <button
            type="button"
            onClick={() => setPestana('importar')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
              pestana === 'importar'
                ? 'bg-emerald-600 text-white shadow-xs'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
            }`}
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            <span>Importar desde Excel (.xlsx)</span>
          </button>
        </div>

        {/* Contenido */}
        <div className="p-5 overflow-y-auto space-y-4 flex-1 text-xs">
          {pestana === 'respaldo' ? (
            <>
              {/* Bloque 1: Descargar */}
              <div className="p-4 rounded-xl bg-indigo-50/70 border border-indigo-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-1">
                  <div className="font-extrabold text-indigo-950 text-sm">
                    1. Descargar Copia de Seguridad (horarios.db)
                  </div>
                  <p className="text-[11px] text-indigo-900/90 leading-relaxed">
                    Guarda un respaldo completo de cursos, docentes, cargas, electivos, salas y versiones guardadas para llevarlo a otro PC o tener copia de seguridad.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleDescargarBd}
                  className="shrink-0 inline-flex items-center justify-center gap-1.5 px-4 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white font-extrabold rounded-xl shadow-xs cursor-pointer"
                >
                  <Download className="w-4 h-4" />
                  <span>Descargar .db</span>
                </button>
              </div>

              {/* Bloque 2: Restaurar */}
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
                <div className="space-y-1">
                  <div className="font-extrabold text-slate-900 text-sm">
                    2. Restaurar Base de Datos desde Archivo (.db)
                  </div>
                  <p className="text-[11px] text-slate-600 leading-relaxed">
                    Sube un archivo <code className="bg-slate-200 px-1 rounded">horarios.db</code> respaldado anteriormente. El sistema valida su integridad y crea automáticamente una copia de seguridad del estado actual en <code className="bg-slate-200 px-1 rounded">backups/</code> antes de reemplazarlo.
                  </p>
                </div>

                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
                  <label className="flex-1 flex items-center gap-2 px-3.5 py-2.5 bg-white border border-dashed border-slate-300 hover:border-indigo-400 rounded-xl cursor-pointer">
                    <Upload className="w-4 h-4 text-slate-500 shrink-0" />
                    <span className="truncate font-semibold text-slate-700">
                      {archivoDb ? archivoDb.name : 'Seleccionar archivo horarios.db...'}
                    </span>
                    <input
                      type="file"
                      accept=".db,.sqlite,.sqlite3"
                      className="hidden"
                      onChange={(e) => setArchivoDb(e.target.files?.[0] || null)}
                    />
                  </label>
                  <button
                    type="button"
                    disabled={!archivoDb || restaurandoDb}
                    onClick={() => setConfirmRestaurar(true)}
                    className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 bg-amber-600 hover:bg-amber-700 text-white font-extrabold rounded-xl shadow-xs cursor-pointer disabled:opacity-45"
                  >
                    {restaurandoDb ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
                    <span>Restaurar ahora</span>
                  </button>
                </div>

                <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-[11px] flex items-start gap-2">
                  <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                  <span>
                    Si el archivo no corresponde al sistema o está dañado, la restauración se cancela automáticamente sin tocar tus datos actuales.
                  </span>
                </div>
              </div>
            </>
          ) : (
            <>
              {/* Paso 1: Descargar plantilla */}
              <div className="p-4 rounded-xl bg-emerald-50/70 border border-emerald-200 space-y-2.5">
                <div className="font-extrabold text-emerald-950 text-sm">
                  Paso 1: Descarga la plantilla Excel oficial
                </div>
                <p className="text-[11px] text-emerald-900/90">
                  Completa las pestañas <strong>Docentes</strong> y <strong>Cargas Horarias</strong> en Excel. Puedes bajar una plantilla limpia con ejemplos o precargada con tus datos actuales para editarla en bloque.
                </p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => handleDescargarPlantilla(false)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl shadow-xs cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Plantilla de Ejemplo (.xlsx)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDescargarPlantilla(true)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-white hover:bg-emerald-100 text-emerald-900 border border-emerald-300 font-bold rounded-xl cursor-pointer"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5" />
                    <span>Exportar datos actuales como plantilla</span>
                  </button>
                </div>
              </div>

              {/* Paso 2: Subir y Simular / Importar */}
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
                <div className="font-extrabold text-slate-900 text-sm">
                  Paso 2: Sube tu Excel y previsualiza antes de guardar
                </div>

                <label className="flex items-center gap-2 px-3.5 py-3 bg-white border border-dashed border-slate-300 hover:border-emerald-500 rounded-xl cursor-pointer">
                  <Upload className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span className="truncate font-semibold text-slate-700">
                    {archivoExcel ? archivoExcel.name : 'Seleccionar archivo Excel (.xlsx)...'}
                  </span>
                  <input
                    type="file"
                    accept=".xlsx"
                    className="hidden"
                    onChange={(e) => {
                      setArchivoExcel(e.target.files?.[0] || null);
                      setSimulacionExcel(null);
                    }}
                  />
                </label>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={!archivoExcel || procesandoExcel}
                    onClick={() => handleProcesarExcel(true)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 bg-white hover:bg-slate-100 text-slate-800 border border-slate-300 font-bold rounded-xl cursor-pointer disabled:opacity-45"
                  >
                    {procesandoExcel ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Eye className="w-3.5 h-3.5" />}
                    <span>Simular (Previsualizar)</span>
                  </button>
                  <button
                    type="button"
                    disabled={!archivoExcel || procesandoExcel}
                    onClick={() => handleProcesarExcel(false)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold rounded-xl shadow-xs cursor-pointer disabled:opacity-45"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>Confirmar e Importar Datos</span>
                  </button>
                </div>

                {simulacionExcel && (
                  <div
                    className={`p-3.5 rounded-xl border space-y-2.5 ${
                      simulacionExcel.solo_simular
                        ? 'bg-sky-50 border-sky-200 text-sky-950'
                        : 'bg-emerald-50 border-emerald-300 text-emerald-950'
                    }`}
                  >
                    <div className="font-extrabold">{simulacionExcel.mensaje}</div>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-[11px]">
                      <div className="bg-white/80 rounded-lg px-2.5 py-1.5 border border-slate-200">
                        Docentes nuevos: <strong>{simulacionExcel.resumen.docentes_creados}</strong>
                      </div>
                      <div className="bg-white/80 rounded-lg px-2.5 py-1.5 border border-slate-200">
                        Docentes actualizados: <strong>{simulacionExcel.resumen.docentes_actualizados}</strong>
                      </div>
                      <div className="bg-white/80 rounded-lg px-2.5 py-1.5 border border-slate-200">
                        Cursos nuevos: <strong>{simulacionExcel.resumen.cursos_creados}</strong>
                      </div>
                      <div className="bg-white/80 rounded-lg px-2.5 py-1.5 border border-slate-200">
                        Cargas nuevas: <strong>{simulacionExcel.resumen.cargas_creadas}</strong>
                      </div>
                      <div className="bg-white/80 rounded-lg px-2.5 py-1.5 border border-slate-200">
                        Cargas actualizadas: <strong>{simulacionExcel.resumen.cargas_actualizadas}</strong>
                      </div>
                      <div className="bg-white/80 rounded-lg px-2.5 py-1.5 border border-slate-200">
                        Asignaturas nuevas: <strong>{simulacionExcel.resumen.materias_creadas}</strong>
                      </div>
                    </div>

                    {simulacionExcel.vista_previa.length > 0 && (
                      <div className="bg-white/80 rounded-lg p-2.5 border border-slate-200 space-y-0.5 text-[11px] max-h-32 overflow-y-auto">
                        {simulacionExcel.vista_previa.map((line, i) => (
                          <div key={i} className="truncate text-slate-700">{line}</div>
                        ))}
                      </div>
                    )}

                    {simulacionExcel.advertencias.length > 0 && (
                      <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-[11px] space-y-0.5">
                        <div className="font-bold flex items-center gap-1">
                          <AlertTriangle className="w-3.5 h-3.5" /> Advertencias ({simulacionExcel.advertencias.length}):
                        </div>
                        {simulacionExcel.advertencias.map((adv, i) => (
                          <div key={i}>• {adv}</div>
                        ))}
                      </div>
                    )}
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

      <ConfirmModal
        isOpen={confirmRestaurar}
        titulo="Restaurar base de datos horarios.db"
        mensaje={`¿Seguro que deseas reemplazar los datos actuales por "${archivoDb?.name || ''}"? Se guardará automáticamente un respaldo previo en backups/ por seguridad.`}
        textoConfirmar="Sí, restaurar base de datos"
        variante="warning"
        cargando={restaurandoDb}
        onCancel={() => setConfirmRestaurar(false)}
        onConfirm={ejecutarRestauracionDb}
      />
    </div>
  );
};

export default ModalRespaldoYDatos;
