'use client';

import { driver, DriveStep } from 'driver.js';
import 'driver.js/dist/driver.css';

export const TOUR_STORAGE_KEY = 'horarios_alafken_tour_driver_v1';

function elementoVisible(selector: string): boolean {
  if (typeof document === 'undefined') return false;
  const el = document.querySelector(selector);
  if (!el) return false;
  const rect = el.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
}

function marcarTourVisto() {
  try {
    if (typeof window !== 'undefined') {
      localStorage.setItem(TOUR_STORAGE_KEY, '1');
    }
  } catch {
    // ignore storage errors
  }
}

export function debeMostrarTourPrimeraVez(): boolean {
  try {
    if (typeof window === 'undefined') return false;
    return !localStorage.getItem(TOUR_STORAGE_KEY);
  } catch {
    return false;
  }
}

function ejecutarPasos(pasosCandidatos: DriveStep[], alTerminar?: () => void) {
  const pasosValidos = pasosCandidatos.filter((step) => {
    if (!step.element) return true;
    if (typeof step.element === 'string') return elementoVisible(step.element);
    return true;
  });

  if (pasosValidos.length === 0) return;

  const instancia = driver({
    showProgress: true,
    allowClose: true,
    animate: true,
    smoothScroll: true,
    stagePadding: 6,
    stageRadius: 12,
    overlayOpacity: 0.58,
    popoverClass: 'alafken-tour-popover',
    nextBtnText: 'Siguiente →',
    prevBtnText: '← Anterior',
    doneBtnText: '¡Entendido!',
    progressText: 'Paso {{current}} de {{total}}',
    steps: pasosValidos,
    onDestroyStarted: () => {
      marcarTourVisto();
      instancia.destroy();
      alTerminar?.();
    },
  });

  instancia.drive();
}

/**
 * Recorrido general del sistema (primera visita o desde Centro de Ayuda).
 */
export function iniciarTourCompleto(opciones?: {
  irAGrilla?: () => void;
  expandirSidebar?: () => void;
}) {
  opciones?.expandirSidebar?.();
  opciones?.irAGrilla?.();

  window.setTimeout(() => {
    const pasos: DriveStep[] = [
      {
        popover: {
          title: '👋 Bienvenido al Sistema de Horarios',
          description:
            'En menos de 1 minuto te mostraremos dónde está cada herramienta. Además, en cualquier sección puedes pulsar <b>Tour de esta sección</b> arriba para ver una guía específica de esa pantalla.',
          align: 'center',
        },
      },
      {
        element: '[data-tour="sidebar-nav"]',
        popover: {
          title: '1. Menú paso a paso (del 1 al 6)',
          description:
            'Sigue este orden: <b>Cursos → Asignaturas → Docentes → Cargas Horarias → Electivos & PIE → Generar Horario</b>. Cada sección tiene su propio tour interactivo.',
          side: 'right',
          align: 'start',
        },
      },
      {
        element: '[data-tour="btn-utilidades"]',
        popover: {
          title: '2. Empezar desde 0, Respaldo e Importar Excel',
          description:
            'Desde <b>Utilidades</b> puedes usar <b>Empezar desde 0 (Precarga)</b> para cargar cursos, 28 asignaturas MINEDUC y docentes editables en 1 clic, o abrir <b>Respaldo BD e Importar Excel</b>.',
          side: 'right',
          align: 'end',
        },
      },
      {
        element: '[data-tour="grilla-vistas"]',
        popover: {
          title: '3. Cuatro formas de ver el horario',
          description:
            'Alterna entre <b>Por Curso</b>, <b>Por Docente</b>, <b>Por Sala</b> (detecta choques en Gimnasio/Laboratorios) y <b>Sábana General</b>.',
          side: 'bottom',
          align: 'start',
        },
      },
      {
        element: '[data-tour="grilla-tabla"]',
        popover: {
          title: '4. Arrastrar y soltar + Candado 🔒',
          description:
            'Arrastra cualquier clase para moverla (<b>verde</b>) o intercambiarla (<b>celeste</b>) sin topes. Usa el <b>candado 🔒</b> para fijar clases antes de regenerar.',
          side: 'top',
          align: 'center',
        },
      },
      {
        element: '[data-tour="grilla-herramientas"]',
        popover: {
          title: '5. Versiones portátiles (.horario.json) y Reemplazos',
          description:
            'Aquí guardas versiones (<code>v1.0</code>, <code>v1.1</code>), exportas archivos <code>.horario.json</code> para compartir entre PCs sin sobrescribir, y buscas <b>¿Quién está libre?</b> para licencias.',
          side: 'bottom',
          align: 'end',
        },
      },
      {
        element: '[data-tour="btn-tour-seccion"]',
        popover: {
          title: '6. Tour específico en cada pantalla',
          description:
            'Cuando entres a <b>Cursos, Asignaturas, Docentes, Cargas o Electivos</b>, haz clic aquí en <b>Tour</b> para que te expliquemos esa sección paso a paso.',
          side: 'bottom',
          align: 'end',
        },
      },
    ];

    ejecutarPasos(pasos);
  }, 320);
}

/**
 * Tours contextuales específicos por sección (Cursos, Asignaturas, Docentes, Cargas, Electivos, Grilla).
 */
export function iniciarTourSeccion(
  seccion: string,
  navegarA?: (sec: string) => void
) {
  if (navegarA) {
    navegarA(seccion);
  }

  window.setTimeout(() => {
    if (seccion === 'cursos') {
      ejecutarPasos([
        {
          popover: {
            title: '🏫 Paso 1: Configuración de Cursos',
            description:
              'Aquí defines todos los cursos del establecimiento (Parvularia, Básica, Media y EPJA) con su jornada y hora oficial de salida.',
            align: 'center',
          },
        },
        {
          element: '[data-tour="cursos-form"]',
          popover: {
            title: 'Crear un nuevo curso',
            description:
              'Ingresa el nombre (ej. <i>1° Básico</i>, <i>3° Medio</i>, <i>EPJA Nivel 1</i>), selecciona el <b>Nivel</b> y la <b>Jornada</b>. El motor calculará automáticamente cuántos bloques semanales caben hasta su hora de salida.',
            side: 'right',
            align: 'start',
          },
        },
        {
          element: '[data-tour="cursos-lista"]',
          popover: {
            title: 'Editar, filtrar y eliminar cursos',
            description:
              'Aquí ves todos los cursos ordenados de Pre-Kínder a EPJA. Puedes buscar, filtrar por nivel y usar <b>Editar</b> directamente en la fila para ajustar nombre, nivel o jornada sin borrar nada.',
            side: 'left',
            align: 'start',
          },
        },
      ]);
      return;
    }

    if (seccion === 'materias') {
      ejecutarPasos([
        {
          popover: {
            title: '📚 Paso 2: Catálogo de Asignaturas',
            description:
              'Aquí administras la lista oficial de ramos del colegio para reutilizarlos rápido al crear cargas horarias.',
            align: 'center',
          },
        },
        {
          element: '[data-tour="materias-form"]',
          popover: {
            title: 'Agregar nueva asignatura',
            description:
              'Escribe el nombre del ramo (ej. <i>Lenguaje y Comunicación</i>, <i>Matemática</i>, <i>Filosofía</i>) y elige su <b>Área</b> (Científica, Humanista, Idiomas, Artística, Deportiva, etc.).',
            side: 'right',
            align: 'start',
          },
        },
        {
          element: '[data-tour="materias-lista"]',
          popover: {
            title: 'Editar en línea y eliminar asignaturas',
            description:
              'Puedes buscar, agrupar por área y presionar <b>Editar</b> o <b>Eliminar</b> en cualquier fila. Si cambias el nombre de una asignatura, el sistema actualiza automáticamente las cargas vinculadas.',
            side: 'left',
            align: 'start',
          },
        },
      ]);
      return;
    }

    if (seccion === 'profesores') {
      ejecutarPasos([
        {
          popover: {
            title: '👩‍🏫 Paso 3: Planta Docente y Disponibilidad',
            description:
              'Configura cada profesor con su contrato, asistencia a Consejo y los bloques donde NO puede hacer clases.',
            align: 'center',
          },
        },
        {
          element: '[data-tour="docentes-form"]',
          popover: {
            title: 'Registrar un docente',
            description:
              'Ingresa nombre completo, tipo (<b>Regular</b> o <b>PIE</b>), jornada laboral y horas de contrato. El sistema calcula la referencia 65/35 de la Ley 20.903 automáticamente.',
            side: 'right',
            align: 'start',
          },
        },
        {
          element: '[data-tour="docentes-consejo"]',
          popover: {
            title: 'Consejo de Profesores (Martes 16:30)',
            description:
              'Viene marcado por defecto. Si un docente está <b>exento de consejo</b>, solo desmarca esta casilla y no se agendará en su horario.',
            side: 'right',
            align: 'center',
          },
        },
        {
          element: '[data-tour="docentes-avanzado"]',
          popover: {
            title: 'Disponibilidad Visual, Ley 20.903 y EPJA',
            description:
              'Abre <b>Ajustes Avanzados</b> para marcar con clics en una grilla visual los bloques donde el docente NO está disponible, activar entrada tardía EPJA o ajustar su desglose no lectivo.',
            side: 'right',
            align: 'center',
          },
        },
        {
          element: '[data-tour="docentes-autorellenar"]',
          popover: {
            title: 'Auto-rellenar horas no lectivas',
            description:
              'Este botón completa automáticamente las horas/minutos faltantes del contrato con Trabajo Pedagógico y Recreo sin mover las clases ya asignadas.',
            side: 'bottom',
            align: 'center',
          },
        },
        {
          element: '[data-tour="docentes-lista"]',
          popover: {
            title: 'Control de carga contractual en vivo',
            description:
              'Revisa en tiempo real el saldo de horas de cada profesor (verde = cuadrado, rojo = sobreasignado) y usa <b>Editar</b> en cualquier ficha para ajustar su disponibilidad cuando quieras.',
            side: 'left',
            align: 'start',
          },
        },
      ]);
      return;
    }

    if (seccion === 'cargas') {
      ejecutarPasos([
        {
          popover: {
            title: '📋 Paso 4: Cargas Horarias (Curso × Asignatura × Docente)',
            description:
              'Aquí conectas qué docente dicta cada asignatura en cada curso, cuántos bloques semanales tiene y si requiere apoyo PIE.',
            align: 'center',
          },
        },
        {
          element: '[data-tour="cargas-avance"]',
          popover: {
            title: 'Avance de bloques por curso',
            description:
              'Cada tarjeta muestra cuántos bloques lleva asignados el curso respecto a su jornada máxima (ej. <code>38/38</code>). <b>Haz clic en un curso</b> para filtrar sus ramos y pre-seleccionarlo automáticamente en el formulario.',
            side: 'bottom',
            align: 'center',
          },
        },
        {
          element: '[data-tour="cargas-form"]',
          popover: {
            title: 'Asignar nueva carga (y apoyo PIE)',
            description:
              'Elige el curso, docente titular, asignatura y bloques semanales. Si el curso tiene <b>PIE</b>, activa Co-Docencia en aula y/o Aula de Recursos (AR) seleccionando la educadora PIE.',
            side: 'right',
            align: 'start',
          },
        },
        {
          element: '[data-tour="cargas-lista"]',
          popover: {
            title: 'Filtros, edición inline y eliminación',
            description:
              'Filtra por curso, docente o solo PIE. Puedes hacer clic en <b>Editar</b> directamente en cualquier fila para cambiar bloques, docente o PIE en segundos.',
            side: 'left',
            align: 'start',
          },
        },
      ]);
      return;
    }

    if (seccion === 'especiales') {
      ejecutarPasos([
        {
          popover: {
            title: '🎓 Paso 5: Electivos Simultáneos y Colaborativos PIE',
            description:
              'Configura los bloques simultáneos de Plan Diferenciado (3° y 4° Medio) y las reuniones de Trabajo Colaborativo (Decreto 170).',
            align: 'center',
          },
        },
        {
          element: '[data-tour="especiales-tabs"]',
          popover: {
            title: 'Alterna entre Electivos y Equipos Colaborativos',
            description:
              'Usa estas dos pestañas para gestionar las <b>Bandas Electivas</b> (clases simultáneas con alumnos) y los <b>Equipos Colaborativos Decreto 170</b> (reuniones multi-docente sin alumnos).',
            side: 'bottom',
            align: 'start',
          },
        },
        {
          element: '[data-tour="electivos-form"]',
          popover: {
            title: 'Crear o editar una Banda de Electivos',
            description:
              'Define el nombre, los bloques semanales, los cursos que se dividen simultáneamente (ej. 3° y 4° Medio) y las asignaturas electivas con su docente y sala.',
            side: 'right',
            align: 'start',
          },
        },
        {
          element: '[data-tour="electivos-distribucion"]',
          popover: {
            title: 'Regla de 2 o 3 bloques seguidos por día',
            description:
              'Aquí decides si una banda de 6 bloques se dicta en <b>3 días × 2 bloques</b> (90 min) o en <b>2 días × 3 bloques seguidos</b> (ej. 13:55 a 16:10 en Última Hora).',
            side: 'right',
            align: 'center',
          },
        },
        {
          element: '[data-tour="electivos-lista"]',
          popover: {
            title: 'Ajuste rápido y edición completa',
            description:
              'En cada banda puedes cambiar al instante su franja horaria y bloques por día con los selectores, o pulsar <b>Editar</b> para modificar sus electivos, docentes, cursos o eliminarla.',
            side: 'left',
            align: 'start',
          },
        },
      ]);
      return;
    }

    if (seccion === 'grilla') {
      iniciarTourGrilla();
      return;
    }

    // Fallback para otras vistas (generar, ventanas, normativa, recomendaciones)
    iniciarTourCompleto();
  }, 260);
}

/**
 * Recorrido rápido enfocado únicamente en las herramientas de la Grilla de Horarios.
 */
export function iniciarTourGrilla(irAGrilla?: () => void) {
  irAGrilla?.();
  window.setTimeout(() => {
    const pasos: DriveStep[] = [
      {
        element: '[data-tour="grilla-vistas"]',
        popover: {
          title: 'Vistas: Curso, Docente, Sala y Sábana',
          description:
            'Cambia fácilmente entre revisar un curso, el horario de un profesor o la ocupación semanal de salas como Gimnasio y Laboratorios.',
          side: 'bottom',
          align: 'start',
        },
      },
      {
        element: '[data-tour="grilla-tabla"]',
        popover: {
          title: 'Arrastra bloques y usa el Candado 🔒',
          description:
            'Arrastra una clase para moverla (<b>verde</b>) o intercambiarla (<b>celeste</b>). Si le pones <b>candado 🔒</b>, el motor respetará esa ubicación al regenerar.',
          side: 'top',
          align: 'center',
        },
      },
      {
        element: '[data-tour="grilla-undo"]',
        popover: {
          title: 'Deshacer / Rehacer (Ctrl+Z)',
          description: 'Revierte o rehace tus últimos movimientos manuales, intercambios o candados con un clic.',
          side: 'bottom',
          align: 'center',
        },
      },
      {
        element: '[data-tour="grilla-prechequeo"]',
        popover: {
          title: 'Pre-chequeo inteligente',
          description: 'Detecta sobrecargas de cursos, disponibilidad docente o choques de candados antes de regenerar.',
          side: 'bottom',
          align: 'center',
        },
      },
      {
        element: '[data-tour="grilla-regenerar"]',
        popover: {
          title: 'Regenerar horario',
          description:
            'Lanza Optimización Profunda (60s) o Rápida (~35s). Antes de reemplazar el horario, el sistema guarda automáticamente un respaldo previo.',
          side: 'bottom',
          align: 'end',
        },
      },
      {
        element: '[data-tour="grilla-herramientas"]',
        popover: {
          title: 'Versiones (.horario.json), Reemplazos y Salas',
          description:
            'Guarda y comparte versiones entre PCs sin sobrescribir, busca <b>¿Quién está libre?</b> para cubrir licencias o configura salas compartidas.',
          side: 'bottom',
          align: 'end',
        },
      },
      {
        element: '[data-tour="grilla-pdf"]',
        popover: {
          title: 'PDF listo para imprimir y Excel',
          description: 'Genera hojas A4 horizontales por curso o docente en 1 clic, o descarga el Excel oficial.',
          side: 'bottom',
          align: 'center',
        },
      },
    ];
    ejecutarPasos(pasos);
  }, 280);
}
