'use client';

import React, { useState } from 'react';
import toast from 'react-hot-toast';
import {
  X,
  HelpCircle,
  Search,
  ArrowRight,
  CheckCircle2,
  Circle,
  Sparkles,
  Lock,
  Undo2,
  ShieldCheck,
  Building2,
  UserCheck,
  GripVertical,
  History,
  FileDown,
  FileSpreadsheet,
  Database,
  PlayCircle,
  BookOpen,
} from 'lucide-react';

interface ResumenProgreso {
  cursos: number;
  materias: number;
  profesores: number;
  cargas: number;
  bloquesHorario: number;
}

interface CentroAyudaModalProps {
  isOpen: boolean;
  onClose: () => void;
  apiBaseUrl?: string;
  resumen: ResumenProgreso;
  onNavegarSeccion: (sec: string) => void;
  onAbrirPrecarga: () => void;
  onAbrirTour: () => void;
  onAbrirTourGrilla?: () => void;
  onAbrirTourSeccion?: (seccion: string) => void;
}

export const CentroAyudaModal: React.FC<CentroAyudaModalProps> = ({
  isOpen,
  onClose,
  apiBaseUrl = '/api-backend',
  resumen,
  onNavegarSeccion,
  onAbrirPrecarga,
  onAbrirTour,
  onAbrirTourGrilla,
  onAbrirTourSeccion,
}) => {
  const [pestana, setPestana] = useState<'pasos' | 'grilla' | 'versiones' | 'faq'>('pasos');
  const [busqueda, setBusqueda] = useState<string>('');

  if (!isOpen) return null;

  const irA = (sec: string) => {
    onClose();
    onNavegarSeccion(sec);
  };

  const descargarGuiaPdf = () => {
    window.open(`${apiBaseUrl}/sistema/guia-pdf?t=${Date.now()}`, '_blank');
    toast.success('Descargando Guía Rápida en PDF...');
  };

  const pasosFlujo = [
    {
      num: 1,
      titulo: 'Cursos y Jornadas',
      descripcion: 'Define los cursos (Parvularia, Básica, Media, EPJA) y su jornada. El motor ajusta automáticamente su hora oficial de salida.',
      seccion: 'cursos',
      listo: resumen.cursos > 0,
      contador: `${resumen.cursos} creados`,
    },
    {
      num: 2,
      titulo: 'Asignaturas del Colegio',
      descripcion: 'Administra el catálogo oficial de ramos. Puedes agregar, editar en línea o eliminar asignaturas (al renombrar se actualizan las cargas).',
      seccion: 'materias',
      listo: resumen.materias > 0,
      contador: `${resumen.materias} ramos`,
    },
    {
      num: 3,
      titulo: 'Docentes y Disponibilidad',
      descripcion: 'Ingresa cada docente con sus horas de contrato, si asiste a Consejo de Profesores y marca en su grilla visual los bloques donde NO puede hacer clases.',
      seccion: 'profesores',
      listo: resumen.profesores > 0,
      contador: `${resumen.profesores} docentes`,
    },
    {
      num: 4,
      titulo: 'Cargas Horarias (Quién enseña qué)',
      descripcion: 'Asigna bloques semanales por curso y asignatura, más apoyo PIE (Co-docencia y Aula de Recursos). También puedes importar todo desde Excel.',
      seccion: 'cargas',
      listo: resumen.cargas > 0,
      contador: `${resumen.cargas} cargas`,
    },
    {
      num: 5,
      titulo: 'Electivos Simultáneos y Colaborativos PIE',
      descripcion: 'Configura bandas de electivos (3° y 4° Medio) en 2 o 3 bloques seguidos por día (ej. 13:55–16:10), y los equipos colaborativos Decreto 170.',
      seccion: 'especiales',
      listo: resumen.cargas > 0,
      contador: 'Opcional / Media y PIE',
    },
    {
      num: 6,
      titulo: 'Pre-chequeo y Generar Horario',
      descripcion: 'Usa el Pre-chequeo para detectar sobrecargas antes de calcular y luego presiona Optimización Profunda (60s) para generar el horario sin topes.',
      seccion: 'grilla',
      listo: resumen.bloquesHorario > 0,
      contador: resumen.bloquesHorario > 0 ? `${resumen.bloquesHorario} bloques` : 'Pendiente',
    },
  ];

  const herramientasGrilla = [
    {
      icono: GripVertical,
      color: 'text-indigo-600 bg-indigo-50 border-indigo-200',
      titulo: 'Arrastrar y soltar con semáforo de topes',
      texto: 'En vista Por Curso o Por Docente, arrastra cualquier clase a otra celda: verde = espacio libre válido, celeste = intercambio automático entre 2 bloques, rojo = tope horario impedido.',
    },
    {
      icono: Lock,
      color: 'text-amber-700 bg-amber-50 border-amber-200',
      titulo: 'Candado para fijar bloques antes de regenerar',
      texto: 'Haz clic en el candado de una clase para fijarla en ese horario. Si luego regeneras el horario, el motor respetará todos tus bloques fijados y solo optimizará el resto.',
    },
    {
      icono: Undo2,
      color: 'text-slate-700 bg-slate-100 border-slate-200',
      titulo: 'Deshacer y Rehacer (Ctrl+Z / Ctrl+Y)',
      texto: 'Cualquier movimiento manual, intercambio o candado se puede deshacer o rehacer al instante desde los botones de la barra superior o con el teclado.',
    },
    {
      icono: ShieldCheck,
      color: 'text-sky-700 bg-sky-50 border-sky-200',
      titulo: 'Pre-chequeo inteligente ("Detector de imposibles")',
      texto: 'Antes de generar, revisa en segundos si algún curso excede su jornada, si a un docente le faltan bloques disponibles o si hay candados en choque, con botón directo para corregirlo.',
    },
    {
      icono: UserCheck,
      color: 'text-emerald-700 bg-emerald-50 border-emerald-200',
      titulo: '¿Quién está libre? (Reemplazos rápidos)',
      texto: 'En Herramientas → ¿Quién está libre?, elige día y bloque para ver al instante qué docentes están libres en el colegio o en hora no lectiva para cubrir una ausencia.',
    },
    {
      icono: Building2,
      color: 'text-purple-700 bg-purple-50 border-purple-200',
      titulo: 'Control de Salas Compartidas y vista "Por Sala"',
      texto: 'El motor evita choques en Gimnasio, Laboratorio, Enlaces, Música, Artes y CRA. Usa la pestaña "Por Sala" para revisar la ocupación semanal de cada espacio.',
    },
  ];

  const herramientasVersiones = [
    {
      icono: History,
      color: 'text-indigo-700 bg-indigo-50 border-indigo-200',
      titulo: 'Versiones numeradas (v1.0, v1.1, v2.0) y Auto-respaldo',
      texto: 'En Herramientas → Versiones y Perfiles guarda cada cambio como nueva versión con estado (Borrador, En Revisión, Oficial) y notas. Además, antes de regenerar se crea un auto-respaldo automático.',
    },
    {
      icono: Sparkles,
      color: 'text-emerald-700 bg-emerald-50 border-emerald-200',
      titulo: 'Compartir versiones entre PCs (.horario.json) sin sobrescribir',
      texto: 'Pulsa "Exportar .json" en cualquier versión para enviarla por correo o WhatsApp. En otro PC usa "Importar Versión desde Otro PC": se suma como nueva versión sin pisar las versiones que ya existían.',
    },
    {
      icono: FileDown,
      color: 'text-rose-700 bg-rose-50 border-rose-200',
      titulo: 'PDF listo para imprimir (1 hoja por curso o docente)',
      texto: 'Desde el botón PDF en la grilla puedes descargar el curso actual, docente actual o todo el colegio en hojas A4 horizontales con logo del colegio.',
    },
    {
      icono: FileSpreadsheet,
      color: 'text-emerald-700 bg-emerald-50 border-emerald-200',
      titulo: 'Exportar Excel oficial e Importación masiva',
      texto: 'Exporta el libro multi-pestaña (Cursos, Docentes, Sábana y Ley 20.903). Para cargar datos al inicio del año, usa Utilidades → Respaldo BD e Importar Excel con simulación previa.',
    },
    {
      icono: Database,
      color: 'text-slate-800 bg-slate-100 border-slate-200',
      titulo: 'Respaldar y Restaurar horarios.db en 1 clic',
      texto: 'En Utilidades → Respaldo BD puedes descargar una copia completa de horarios.db o restaurar una anterior con validación de integridad y copia previa automática.',
    },
  ];

  const faqs = [
    {
      p: '¿Cómo empiezo un horario desde 0 sin digitar todo uno por uno?',
      r: 'Abre el menú lateral → Utilidades → "Empezar desde 0 (Precarga)". Puedes activar cursos por nivel, 28 asignaturas oficiales MINEDUC, 12 docentes base editables y 6 salas compartidas en modo "Sumar sin borrar" o "Limpiar y empezar desde 0".',
    },
    {
      p: '¿Qué hago si el horario no se puede generar o sale infactible?',
      r: 'Presiona el botón "Pre-chequeo" en la grilla de horarios. Te mostrará en español claro qué curso supera su jornada, qué docente tiene pocos bloques disponibles o si hay candados chocando, con botón directo para ir a corregirlo.',
    },
    {
      p: '¿Cómo dejo a un docente exento del Consejo de Profesores?',
      r: 'Ve a la sección Docentes, edita la ficha del profesor y desmarca la casilla "Asiste a Consejo de Profesores". Al guardar se elimina el consejo de su horario.',
    },
    {
      p: '¿Cómo pongo electivos de 6 bloques en 2 días seguidos (ej. 13:55 a 16:10)?',
      r: 'En Electivos & PIE, edita la banda electiva y elige "Última hora (13:55 - 16:10)" y "2 días (3 blq seguidos/día)". Luego vuelve a generar el horario.',
    },
    {
      p: '¿Cómo paso una versión de horario a otro PC sin sobrescribir todo?',
      r: 'No necesitas reemplazar horarios.db cada vez: entra a Herramientas → Versiones y Perfiles → "Exportar .json" en la versión que quieres compartir. En el otro PC usa la pestaña "Importar Versión desde Otro PC" y se agregará como una versión nueva.',
    },
    {
      p: '¿Si presiono "Actualizar" se borran los datos de mi colegio?',
      r: 'Nunca. El actualizador respalda automáticamente horarios.db en la carpeta backups/ y solo actualiza el diseño/archivos del sistema dejando tus datos intactos.',
    },
  ];

  const q = busqueda.trim().toLowerCase();
  const coincide = (txt: string) => !q || txt.toLowerCase().includes(q);

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-4xl w-full max-h-[90vh] flex flex-col overflow-hidden">
        {/* Cabecera */}
        <div className="px-5 py-4 bg-slate-900 text-white flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="w-9 h-9 rounded-xl bg-indigo-500 text-white flex items-center justify-center">
              <HelpCircle className="w-5 h-5" />
            </span>
            <div>
              <h2 className="text-sm sm:text-base font-extrabold">
                Centro de Ayuda y Guía Rápida del Sistema
              </h2>
              <p className="text-[11px] text-slate-300">
                Todo lo que puedes hacer paso a paso para armar, ajustar, versionar y compartir horarios
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                onClose();
                onAbrirTour();
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold cursor-pointer"
            >
              <PlayCircle className="w-3.5 h-3.5" />
              <span>Tour interactivo</span>
            </button>
            {onAbrirTourGrilla && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onAbrirTourGrilla();
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold cursor-pointer"
              >
                <PlayCircle className="w-3.5 h-3.5" />
                <span>Tour Grilla</span>
              </button>
            )}
            <button
              type="button"
              onClick={descargarGuiaPdf}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white text-xs font-bold cursor-pointer border border-white/15"
            >
              <FileDown className="w-3.5 h-3.5" />
              <span>Guía PDF</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 cursor-pointer"
              aria-label="Cerrar"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Pestañas + Buscador */}
        <div className="px-5 py-3 bg-slate-50 border-b border-slate-200 flex flex-col md:flex-row md:items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-1.5">
            {[
              { id: 'pasos', label: '1. Crear Horario (Paso a Paso)' },
              { id: 'grilla', label: '2. Grilla y Trucos' },
              { id: 'versiones', label: '3. Versiones, PDF y Respaldo' },
              { id: 'faq', label: '4. Preguntas Frecuentes' },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setPestana(t.id as any)}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                  pestana === t.id
                    ? 'bg-indigo-600 text-white shadow-xs'
                    : 'bg-white text-slate-600 hover:bg-slate-200/70 border border-slate-200'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="relative w-full md:w-56">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              placeholder="Buscar función o duda..."
              className="w-full pl-8 pr-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>
        </div>

        {/* Contenido */}
        <div className="p-5 overflow-y-auto space-y-4 flex-1 text-xs">
          {pestana === 'pasos' && (
            <>
              <div className="p-4 rounded-xl bg-indigo-50 border border-indigo-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <div className="font-extrabold text-indigo-950 text-sm flex items-center gap-1.5">
                    <Sparkles className="w-4 h-4 text-indigo-600" />
                    <span>¿Empezando desde 0 en un colegio nuevo?</span>
                  </div>
                  <p className="text-[11px] text-indigo-900 mt-0.5">
                    Ahorra tiempo precargando cursos base, 28 asignaturas MINEDUC, docentes plantilla editables y salas compartidas con 1 clic.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onAbrirPrecarga();
                  }}
                  className="shrink-0 inline-flex items-center gap-1.5 px-3.5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-xl shadow-xs cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Abrir Precarga Básica</span>
                </button>
              </div>

              <div className="space-y-2.5">
                {pasosFlujo
                  .filter((p) => coincide(`${p.titulo} ${p.descripcion}`))
                  .map((p) => (
                    <div
                      key={p.num}
                      className="p-3.5 rounded-xl bg-white border border-slate-200 hover:border-indigo-300 transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="flex items-start gap-3">
                        <div className="mt-0.5 shrink-0">
                          {p.listo ? (
                            <CheckCircle2 className="w-5 h-5 text-emerald-600" />
                          ) : (
                            <Circle className="w-5 h-5 text-slate-300" />
                          )}
                        </div>
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="px-2 py-0.5 rounded-md bg-slate-900 text-white text-[10px] font-black">
                              Paso {p.num}
                            </span>
                            <span className="font-extrabold text-slate-900 text-sm">{p.titulo}</span>
                            <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 text-[10px] font-bold">
                              {p.contador}
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-600 mt-1 leading-relaxed">{p.descripcion}</p>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {onAbrirTourSeccion && (
                          <button
                            type="button"
                            onClick={() => {
                              onClose();
                              onAbrirTourSeccion(p.seccion);
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 rounded-lg font-bold text-xs cursor-pointer"
                            title={`Iniciar tour interactivo con foco en ${p.titulo}`}
                          >
                            <PlayCircle className="w-3.5 h-3.5" />
                            <span>Ver tour</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => irA(p.seccion)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200 rounded-lg font-bold text-xs cursor-pointer"
                        >
                          <span>Ir a sección</span>
                          <ArrowRight className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
              </div>
            </>
          )}

          {pestana === 'grilla' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {herramientasGrilla
                .filter((h) => coincide(`${h.titulo} ${h.texto}`))
                .map((h, idx) => {
                  const Icono = h.icono;
                  return (
                    <div
                      key={idx}
                      className="p-4 rounded-xl bg-white border border-slate-200 space-y-2 shadow-2xs"
                    >
                      <div className="flex items-center gap-2.5">
                        <span className={`w-8 h-8 rounded-lg border flex items-center justify-center shrink-0 ${h.color}`}>
                          <Icono className="w-4 h-4" />
                        </span>
                        <h4 className="font-extrabold text-slate-900 text-xs sm:text-sm leading-tight">
                          {h.titulo}
                        </h4>
                      </div>
                      <p className="text-[11px] text-slate-600 leading-relaxed">{h.texto}</p>
                    </div>
                  );
                })}
            </div>
          )}

          {pestana === 'versiones' && (
            <div className="space-y-3">
              {herramientasVersiones
                .filter((h) => coincide(`${h.titulo} ${h.texto}`))
                .map((h, idx) => {
                  const Icono = h.icono;
                  return (
                    <div
                      key={idx}
                      className="p-4 rounded-xl bg-white border border-slate-200 flex items-start gap-3 shadow-2xs"
                    >
                      <span className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 ${h.color}`}>
                        <Icono className="w-4 h-4" />
                      </span>
                      <div>
                        <h4 className="font-extrabold text-slate-900 text-sm">{h.titulo}</h4>
                        <p className="text-[11px] text-slate-600 mt-1 leading-relaxed">{h.texto}</p>
                      </div>
                    </div>
                  );
                })}
            </div>
          )}

          {pestana === 'faq' && (
            <div className="space-y-2.5">
              {faqs
                .filter((f) => coincide(`${f.p} ${f.r}`))
                .map((f, idx) => (
                  <div
                    key={idx}
                    className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5"
                  >
                    <div className="font-extrabold text-slate-900 text-xs sm:text-sm flex items-start gap-2">
                      <BookOpen className="w-4 h-4 text-indigo-600 shrink-0 mt-0.5" />
                      <span>{f.p}</span>
                    </div>
                    <p className="text-[11px] text-slate-700 leading-relaxed pl-6">{f.r}</p>
                  </div>
                ))}
            </div>
          )}
        </div>

        {/* Pie */}
        <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
          <span>Tip: Puedes volver a abrir esta guía en cualquier momento desde el menú lateral.</span>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 bg-slate-800 hover:bg-slate-900 text-white rounded-xl font-bold cursor-pointer"
          >
            Entendido
          </button>
        </div>
      </div>
    </div>
  );
};

export default CentroAyudaModal;
