'use client';

import React, { useState } from 'react';
import toast from 'react-hot-toast';
import {
  X,
  Sparkles,
  School,
  BookOpen,
  Users,
  Building2,
  ShieldCheck,
  AlertTriangle,
  Loader2,
  CheckCircle2,
} from 'lucide-react';
import ConfirmModal from './ConfirmModal';

interface ModalPrecargaBasicaProps {
  isOpen: boolean;
  onClose: () => void;
  apiBaseUrl?: string;
  onPrecargaCompletada?: () => void | Promise<void>;
}

export const ModalPrecargaBasica: React.FC<ModalPrecargaBasicaProps> = ({
  isOpen,
  onClose,
  apiBaseUrl = '/api-backend',
  onPrecargaCompletada,
}) => {
  const [modo, setModo] = useState<'sumar' | 'limpiar'>('sumar');
  const [incluirParvularia, setIncluirParvularia] = useState<boolean>(true);
  const [incluirBasica, setIncluirBasica] = useState<boolean>(true);
  const [incluirMedia, setIncluirMedia] = useState<boolean>(true);
  const [incluirEpja, setIncluirEpja] = useState<boolean>(false);
  const [incluirAsignaturas, setIncluirAsignaturas] = useState<boolean>(true);
  const [incluirDocentesBase, setIncluirDocentesBase] = useState<boolean>(true);
  const [incluirSalas, setIncluirSalas] = useState<boolean>(true);

  const [ejecutando, setEjecutando] = useState<boolean>(false);
  const [confirmLimpiar, setConfirmLimpiar] = useState<boolean>(false);

  if (!isOpen) return null;

  const algoSeleccionado =
    incluirParvularia ||
    incluirBasica ||
    incluirMedia ||
    incluirEpja ||
    incluirAsignaturas ||
    incluirDocentesBase ||
    incluirSalas;

  const ejecutarPrecarga = async () => {
    setConfirmLimpiar(false);
    const toastId = toast.loading(
      modo === 'limpiar'
        ? 'Respaldando BD actual y preparando colegio base desde 0...'
        : 'Precargando datos básicos seleccionados...'
    );
    setEjecutando(true);
    try {
      const res = await fetch(`${apiBaseUrl}/sistema/precarga-basica`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          modo,
          incluir_parvularia: incluirParvularia,
          incluir_basica: incluirBasica,
          incluir_media: incluirMedia,
          incluir_epja: incluirEpja,
          incluir_asignaturas: incluirAsignaturas,
          incluir_docentes_base: incluirDocentesBase,
          incluir_salas_compartidas: incluirSalas,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.detail || 'Error al ejecutar la precarga.');

      toast.success(json.message || 'Precarga básica completada con éxito.', {
        id: toastId,
        duration: 5000,
      });
      if (onPrecargaCompletada) await onPrecargaCompletada();
      onClose();
    } catch (err: any) {
      toast.error(err.message || 'Error en la precarga básica.', { id: toastId });
    } finally {
      setEjecutando(false);
    }
  };

  const handleClickAplicar = () => {
    if (!algoSeleccionado) {
      toast.error('Marca al menos un módulo para precargar.');
      return;
    }
    if (modo === 'limpiar') {
      setConfirmLimpiar(true);
    } else {
      ejecutarPrecarga();
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-2xl w-full max-h-[90vh] flex flex-col overflow-hidden">
        {/* Cabecera */}
        <div className="px-5 py-4 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <span className="w-9 h-9 rounded-xl bg-indigo-600 text-white flex items-center justify-center">
              <Sparkles className="w-4 h-4" />
            </span>
            <div>
              <h3 className="text-sm font-extrabold text-slate-900">
                Asistente de Precarga Básica — Empezar un Horario desde 0
              </h3>
              <p className="text-[11px] text-slate-500">
                Carga solo la estructura base (cursos, asignaturas MINEDUC, docentes plantilla y salas) sin duplicar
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

        {/* Cuerpo */}
        <div className="p-5 overflow-y-auto space-y-4 flex-1 text-xs">
          {/* Selector de Modo */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => setModo('sumar')}
              className={`p-3.5 rounded-xl border text-left transition-all cursor-pointer ${
                modo === 'sumar'
                  ? 'bg-emerald-50 border-emerald-400 ring-1 ring-emerald-300'
                  : 'bg-white border-slate-200 hover:border-slate-300'
              }`}
            >
              <div className="font-extrabold text-slate-900 flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-emerald-600" />
                <span>Sumar sin borrar (Recomendado)</span>
              </div>
              <p className="text-[11px] text-slate-600 mt-1">
                Agrega solo los cursos, ramos o docentes que aún no existan. Conserva intacto todo lo que ya tienes.
              </p>
            </button>

            <button
              type="button"
              onClick={() => setModo('limpiar')}
              className={`p-3.5 rounded-xl border text-left transition-all cursor-pointer ${
                modo === 'limpiar'
                  ? 'bg-amber-50 border-amber-400 ring-1 ring-amber-300'
                  : 'bg-white border-slate-200 hover:border-slate-300'
              }`}
            >
              <div className="font-extrabold text-slate-900 flex items-center gap-1.5">
                <AlertTriangle className="w-4 h-4 text-amber-600" />
                <span>Limpiar y empezar desde 0</span>
              </div>
              <p className="text-[11px] text-slate-600 mt-1">
                Crea respaldo automático en <code className="bg-slate-200 px-1 rounded">backups/</code>, vacía la planificación y carga solo lo que elijas abajo.
              </p>
            </button>
          </div>

          {/* Módulos seleccionables */}
          <div className="space-y-3">
            {/* Bloque 1: Cursos */}
            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
              <div className="font-extrabold text-slate-800 flex items-center gap-1.5">
                <School className="w-4 h-4 text-indigo-600" />
                <span>1. Cursos base por nivel (con jornada y salida oficial)</span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <label className="flex items-center gap-2 p-2 rounded-lg bg-white border border-slate-200 cursor-pointer font-semibold">
                  <input
                    type="checkbox"
                    checked={incluirParvularia}
                    onChange={(e) => setIncluirParvularia(e.target.checked)}
                    className="rounded text-indigo-600"
                  />
                  <span>Parvularia (2)</span>
                </label>
                <label className="flex items-center gap-2 p-2 rounded-lg bg-white border border-slate-200 cursor-pointer font-semibold">
                  <input
                    type="checkbox"
                    checked={incluirBasica}
                    onChange={(e) => setIncluirBasica(e.target.checked)}
                    className="rounded text-indigo-600"
                  />
                  <span>Básica 1°–8° (8)</span>
                </label>
                <label className="flex items-center gap-2 p-2 rounded-lg bg-white border border-slate-200 cursor-pointer font-semibold">
                  <input
                    type="checkbox"
                    checked={incluirMedia}
                    onChange={(e) => setIncluirMedia(e.target.checked)}
                    className="rounded text-indigo-600"
                  />
                  <span>Media 1°–4° (4)</span>
                </label>
                <label className="flex items-center gap-2 p-2 rounded-lg bg-white border border-slate-200 cursor-pointer font-semibold">
                  <input
                    type="checkbox"
                    checked={incluirEpja}
                    onChange={(e) => setIncluirEpja(e.target.checked)}
                    className="rounded text-indigo-600"
                  />
                  <span>EPJA N1–N2 (2)</span>
                </label>
              </div>
            </div>

            {/* Bloque 2: Asignaturas */}
            <label className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 flex items-start gap-3 cursor-pointer hover:border-indigo-300">
              <input
                type="checkbox"
                checked={incluirAsignaturas}
                onChange={(e) => setIncluirAsignaturas(e.target.checked)}
                className="mt-1 rounded text-indigo-600"
              />
              <div>
                <div className="font-extrabold text-slate-800 flex items-center gap-1.5">
                  <BookOpen className="w-4 h-4 text-emerald-600" />
                  <span>2. Catálogo de Asignaturas Oficiales MINEDUC (28 ramos)</span>
                </div>
                <p className="text-[11px] text-slate-600 mt-0.5">
                  Incluye Lenguaje, Matemática, Inglés, Historia, Ciencias, Biología/Química/Física, Ed. Física, Artes, Música, Tecnología, Orientación, Filosofía, Electivos Media y Parvularia.
                </p>
              </div>
            </label>

            {/* Bloque 3: Docentes base */}
            <label className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 flex items-start gap-3 cursor-pointer hover:border-indigo-300">
              <input
                type="checkbox"
                checked={incluirDocentesBase}
                onChange={(e) => setIncluirDocentesBase(e.target.checked)}
                className="mt-1 rounded text-indigo-600"
              />
              <div>
                <div className="font-extrabold text-slate-800 flex items-center gap-1.5">
                  <Users className="w-4 h-4 text-purple-600" />
                  <span>3. Planta Docente Base Editable (12 docentes por especialidad)</span>
                </div>
                <p className="text-[11px] text-slate-600 mt-0.5">
                  Crea perfiles listos por área (Lenguaje, Matemática, Inglés, Ciencias, Historia, Ed. Física, Artes/Música, Párvulos y PIE Básica/Media) con contratos estándar para que luego solo pongas sus nombres reales.
                </p>
              </div>
            </label>

            {/* Bloque 4: Salas */}
            <label className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 flex items-start gap-3 cursor-pointer hover:border-indigo-300">
              <input
                type="checkbox"
                checked={incluirSalas}
                onChange={(e) => setIncluirSalas(e.target.checked)}
                className="mt-1 rounded text-indigo-600"
              />
              <div>
                <div className="font-extrabold text-slate-800 flex items-center gap-1.5">
                  <Building2 className="w-4 h-4 text-sky-600" />
                  <span>4. Salas Compartidas Estándar (6 espacios)</span>
                </div>
                <p className="text-[11px] text-slate-600 mt-0.5">
                  Gimnasio, Laboratorio de Ciencias, Enlaces, Sala de Música, Taller de Artes y Biblioteca CRA.
                </p>
              </div>
            </label>
          </div>
        </div>

        {/* Pie */}
        <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 bg-slate-200 hover:bg-slate-300 text-slate-700 font-bold rounded-xl text-xs cursor-pointer"
          >
            Cancelar
          </button>
          <button
            type="button"
            disabled={!algoSeleccionado || ejecutando}
            onClick={handleClickAplicar}
            className="inline-flex items-center gap-1.5 px-5 py-2 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-45 text-white font-extrabold rounded-xl text-xs shadow-xs cursor-pointer"
          >
            {ejecutando ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
            <span>
              {ejecutando
                ? 'Cargando...'
                : modo === 'limpiar'
                ? 'Limpiar BD y Precargar Seleccionados'
                : 'Precargar Datos Seleccionados'}
            </span>
          </button>
        </div>
      </div>

      <ConfirmModal
        isOpen={confirmLimpiar}
        titulo="Limpiar planificación y empezar desde 0"
        mensaje="Se guardará un respaldo automático de horarios.db en backups/, luego se limpiarán cursos, docentes, cargas y horario actual para cargar solo los módulos que marcaste. ¿Continuar?"
        textoConfirmar="Sí, respaldar y empezar desde 0"
        variante="warning"
        cargando={ejecutando}
        onCancel={() => setConfirmLimpiar(false)}
        onConfirm={ejecutarPrecarga}
      />
    </div>
  );
};

export default ModalPrecargaBasica;
