'use client';

import React, { useState, useMemo, useEffect } from 'react';
import toast from 'react-hot-toast';
import {
  HorarioItemDetallado,
  GenerarHorarioResponse,
  Profesor,
  formatearMinutos,
} from '../types/horario';
import ModalPerfilesHorario from './ModalPerfilesHorario';

interface HorarioGridProps {
  data: GenerarHorarioResponse | null;
  isLoading?: boolean;
  onGenerarHorario?: () => void;
  onGenerarHorarioProfundo?: () => void;
  onSeedDemo?: () => void;
  apiBaseUrl?: string;
  onVerAuditoriaVentanas?: () => void;
  onRecargar?: () => void | Promise<void>;
}

const DIAS_SEMANA = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes'];

const BLOQUES_DIURNOS = [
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
];

export const BLOQUE_CONSEJO_PROFESORES = 'Consejo de Profesores (16:30 - 18:30)';

const BLOQUES_EPJA = [
  'Bloque 11 EPJA (18:00 - 19:00)',
  'Bloque 12 EPJA (19:15 - 20:15)',
];

const BLOQUES_ORDENADOS = [...BLOQUES_DIURNOS, BLOQUE_CONSEJO_PROFESORES, ...BLOQUES_EPJA];

export const HorarioGrid: React.FC<HorarioGridProps> = ({
  data,
  isLoading = false,
  onGenerarHorario,
  onGenerarHorarioProfundo,
  onSeedDemo,
  apiBaseUrl = '/api-backend',
  onVerAuditoriaVentanas,
  onRecargar,
}) => {
  // Filtros
  const [nivelFiltro, setNivelFiltro] = useState<string>('todos');
  const [cursoFiltro, setCursoFiltro] = useState<string>('todos');
  const [profesorFiltro, setProfesorFiltro] = useState<string>('todos');
  const [tipoActividadFiltro, setTipoActividadFiltro] = useState<string>('todos');
  const [diaFiltro, setDiaFiltro] = useState<string>('todos');
  const [jornadaFiltro, setJornadaFiltro] = useState<'todas' | 'manana' | 'tarde' | 'epja'>('todas');

  // Estado del Modal de Impresión Selectiva
  const [mostrarModalImpresion, setMostrarModalImpresion] = useState<boolean>(false);
  const [mostrarModalPerfiles, setMostrarModalPerfiles] = useState<boolean>(false);
  const [modoImpresion, setModoImpresion] = useState<'curso' | 'profesor'>('curso');
  const [busquedaImpresion, setBusquedaImpresion] = useState<string>('');
  const [cursosSeleccionadosImp, setCursosSeleccionadosImp] = useState<number[]>([]);
  const [profesoresSeleccionadosImp, setProfesoresSeleccionadosImp] = useState<number[]>([]);
  const [incluirDesgloseProf, setIncluirDesgloseProf] = useState<boolean>(true);
  const [profesoresCompletos, setProfesoresCompletos] = useState<Profesor[]>([]);
  const [descargandoExcel, setDescargandoExcel] = useState<boolean>(false);

  const handleDescargarExcel = async () => {
    const toastId = toast.loading('Generando libro Excel institucional con todas las pestañas...');
    try {
      setDescargandoExcel(true);
      const res = await fetch(`${apiBaseUrl}/exportar-excel`);
      if (!res.ok) {
        throw new Error('Error al generar el archivo Excel');
      }
      const blob = await res.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const fechaStr = new Date().toISOString().slice(0, 10).replace(/-/g, '');
      a.download = `Horarios_Oficiales_Colegio_A_Lafken_${fechaStr}.xlsx`;
      document.body.appendChild(a);
      a.click();
      window.URL.revokeObjectURL(url);
      document.body.removeChild(a);
      toast.success('¡Excel oficial descargado exitosamente!', { id: toastId, duration: 4000 });
    } catch (err: any) {
      toast.error(err.message || 'Error al descargar el archivo Excel', { id: toastId });
    } finally {
      setDescargandoExcel(false);
    }
  };

  // Cargar datos completos de profesores (para el cuadro DESGLOSE CARGA HORARIA al imprimir)
  useEffect(() => {
    fetch(`${apiBaseUrl}/profesores`)
      .then((r) => (r.ok ? r.json() : []))
      .then((profs) => {
        if (Array.isArray(profs)) setProfesoresCompletos(profs);
      })
      .catch(() => { });
  }, [apiBaseUrl, data]);

  // Días visibles según filtros de navegación rápida
  const diasVisibles = useMemo(() => {
    if (diaFiltro === 'todos') return DIAS_SEMANA;
    return [diaFiltro];
  }, [diaFiltro]);

  // Listas de Cursos y Docentes disponibles
  const { cursosDisponibles, profesoresDisponibles } = useMemo(() => {
    if (!data?.horarios) return { cursosDisponibles: [], profesoresDisponibles: [] };

    const cursosMap = new Map<number, { id: number; nombre: string; nivel: string }>();
    const profsMap = new Map<number, { id: number; nombre: string; esPie: boolean }>();

    data.horarios.forEach((item) => {
      if (item.curso_id && item.curso_nombre && !item.curso_nombre.includes('Sin curso')) {
        cursosMap.set(item.curso_id, {
          id: item.curso_id,
          nombre: item.curso_nombre,
          nivel: (item.curso_nivel as string) || 'General',
        });
      }

      if (item.profesor_regular_id && item.profesor_regular_nombre) {
        profsMap.set(item.profesor_regular_id, {
          id: item.profesor_regular_id,
          nombre: item.profesor_regular_nombre,
          esPie: false,
        });
      }

      if (item.profesor_pie_id && item.profesor_pie_nombre) {
        profsMap.set(item.profesor_pie_id, {
          id: item.profesor_pie_id,
          nombre: item.profesor_pie_nombre,
          esPie: true,
        });
      }
    });

    return {
      cursosDisponibles: Array.from(cursosMap.values()),
      profesoresDisponibles: Array.from(profsMap.values()),
    };
  }, [data]);

  // Bloques visibles: NUNCA incluye Consejo de Profesores en la vista de alumnos (cursos)
  const bloquesVisibles = useMemo(() => {
    // Si se está filtrando por un Curso de Alumnos específico:
    if (cursoFiltro !== 'todos' && cursoFiltro !== 'no_lectivas') {
      const cur = cursosDisponibles.find((c) => c.id === Number(cursoFiltro));
      const nom = cur?.nombre.toLowerCase() || '';
      const niv = cur?.nivel;
      if (niv === 'EPJA') return BLOQUES_EPJA;
      if (nom.includes('pre-kínder') || nom.includes('prekinder')) return BLOQUES_DIURNOS.slice(6, 10);
      if (nom.includes('kínder') || nom.includes('kinder') || nom.includes('1°') || nom.includes('2°')) return BLOQUES_DIURNOS.slice(0, 6);
      if (niv === 'Basica') return BLOQUES_DIURNOS.slice(0, 8);
      return BLOQUES_DIURNOS.slice(0, 9);
    }

    if (jornadaFiltro === 'manana') return BLOQUES_DIURNOS.slice(0, 6);
    if (jornadaFiltro === 'tarde') return [...BLOQUES_DIURNOS.slice(6, 10), BLOQUE_CONSEJO_PROFESORES];
    if (jornadaFiltro === 'epja') return BLOQUES_EPJA;
    return BLOQUES_ORDENADOS;
  }, [jornadaFiltro, cursoFiltro, cursosDisponibles]);

  // Indexación de celdas matriciales [dia][bloque]
  const matrizHorario = useMemo(() => {
    const mapa: Record<string, Record<string, HorarioItemDetallado[]>> = {};

    DIAS_SEMANA.forEach((dia) => {
      mapa[dia] = {};
      BLOQUES_ORDENADOS.forEach((bloque) => {
        mapa[dia][bloque] = [];
      });
    });

    if (!data?.horarios) return mapa;

    data.horarios.forEach((item) => {
      // 0. Filtro por Nivel Educativo
      if (nivelFiltro !== 'todos') {
        if (item.curso_nivel && item.curso_nivel !== nivelFiltro) return;
      }

      // 1. Filtro por Curso (Soporta electivos multi-curso con cursos_ids)
      if (cursoFiltro !== 'todos') {
        if (cursoFiltro === 'no_lectivas') {
          if (item.curso_id || (item.cursos_ids && item.cursos_ids.length > 0)) return;
        } else {
          const idCursoFiltro = Number(cursoFiltro);
          const coincideDirecto = item.curso_id === idCursoFiltro;
          const coincideMulti = item.cursos_ids && item.cursos_ids.includes(idCursoFiltro);
          if (!coincideDirecto && !coincideMulti) {
            return;
          }
        }
      }

      // 2. Filtro por Docente (Horario personal del profesor)
      if (profesorFiltro !== 'todos') {
        const idProf = Number(profesorFiltro);
        const esRegular = item.profesor_regular_id === idProf;
        const esPie = item.profesor_pie_id === idProf;
        if (!esRegular && !esPie) {
          return;
        }
      }

      // 3. Filtro por Tipo de Actividad
      if (tipoActividadFiltro !== 'todos' && item.tipo_actividad !== tipoActividadFiltro) {
        return;
      }

      if (mapa[item.dia] && mapa[item.dia][item.bloque]) {
        mapa[item.dia][item.bloque].push(item);
      }
    });

    return mapa;
  }, [data, nivelFiltro, cursoFiltro, profesorFiltro, tipoActividadFiltro]);

  // Estadísticas del Horario
  const metricas = useMemo(() => {
    if (!data?.horarios)
      return { total: 0, regulares: 0, coDocencia: 0, ar: 0, electivos: 0, colab: 0, noLectivas: 0 };
    const h = data.horarios;
    return {
      total: h.length,
      regulares: h.filter((x) => x.tipo_actividad === 'CLASE_REGULAR').length,
      coDocencia: h.filter((x) => x.tipo_actividad === 'CO_DOCENCIA').length,
      ar: h.filter((x) => x.tipo_actividad === 'AULA_RECURSOS').length,
      electivos: h.filter((x) => x.tipo_actividad === 'ELECTIVO').length,
      colab: h.filter((x) => x.tipo_actividad === 'TRABAJO_COLABORATIVO').length,
      noLectivas: h.filter(
        (x) =>
          x.tipo_actividad === 'LEY_20903' ||
          x.tipo_actividad === 'REUNION_COORDINACION' ||
          x.tipo_actividad === 'ATENCION_APODERADOS' ||
          x.tipo_actividad === 'TRABAJO_PEDAGOGICO'
      ).length,
    };
  }, [data]);

  // =========================================================================
  // GENERADOR DE IMPRESIÓN SELECTIVA (POR CURSO O POR PROFESOR)
  // =========================================================================
  const abrirDocumentoImpresion = (tituloDoc: string, paginasHtml: string[]) => {
    const win = window.open('', '_blank', 'width=1200,height=850');
    if (!win) {
      toast.error('Por favor permite las ventanas emergentes en tu navegador para abrir la vista de impresión.');
      return;
    }
    toast.success(`Preparando impresión: ${tituloDoc}`);

    const htmlCompleto = `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8" />
  <title>${tituloDoc}</title>
  <style>
    @page {
      size: landscape;
      margin: 7mm;
    }
    * {
      box-sizing: border-box;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    body {
      font-family: 'Segoe UI', Roboto, Arial, sans-serif;
      color: #0f172a;
      background: #f8fafc;
      margin: 0;
      padding: 0;
    }
    .no-print {
      position: sticky;
      top: 0;
      z-index: 50;
      background: #1e293b;
      color: white;
      padding: 10px 20px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      box-shadow: 0 2px 8px rgba(0,0,0,0.2);
    }
    .no-print button {
      cursor: pointer;
      border: none;
      border-radius: 8px;
      padding: 8px 16px;
      font-weight: 700;
      font-size: 13px;
    }
    .btn-print {
      background: #4f46e5;
      color: white;
    }
    .btn-close {
      background: #475569;
      color: white;
      margin-left: 8px;
    }
    .sheet {
      background: white;
      max-width: 1120px;
      margin: 14px auto;
      padding: 12px 16px;
      border: 1px solid #cbd5e1;
      border-radius: 8px;
    }
    .page-break {
      page-break-after: always;
      break-after: page;
    }
    @media print {
      body { background: white; }
      .no-print { display: none !important; }
      .sheet {
        max-width: 100%;
        margin: 0;
        padding: 0;
        border: none;
      }
    }
    .header-box {
      display: flex;
      align-items: center;
      justify-content: space-between;
      border-bottom: 2px solid #1e293b;
      padding-bottom: 6px;
      margin-bottom: 8px;
    }
    .header-title {
      font-size: 17px;
      font-weight: 800;
      color: #0f172a;
      margin: 0;
    }
    .header-sub {
      font-size: 11px;
      color: #475569;
      margin-top: 2px;
    }
    .badge-meta {
      background: #eef2ff;
      border: 1px solid #c7d2fe;
      color: #312e81;
      padding: 4px 10px;
      border-radius: 6px;
      font-size: 11px;
      font-weight: 700;
      text-align: right;
    }
    table.timetable {
      width: 100%;
      border-collapse: collapse;
      table-layout: fixed;
    }
    table.timetable th, table.timetable td {
      border: 1px solid #94a3b8;
      padding: 4px 5px;
      vertical-align: top;
      font-size: 10px;
    }
    table.timetable thead th {
      background: #1e293b;
      color: white;
      font-weight: 700;
      text-transform: uppercase;
      text-align: center;
      padding: 5px;
      font-size: 10.5px;
    }
    .col-bloque {
      width: 118px;
      background: #f1f5f9;
      text-align: center;
      vertical-align: middle !important;
      font-weight: 700;
    }
    .recreo-row td {
      background: #ecfdf5 !important;
      color: #065f46;
      text-align: center;
      font-weight: 700;
      padding: 3px 6px !important;
      font-size: 9.5px;
    }
    .almuerzo-row td {
      background: #fff1f2 !important;
      color: #881337;
      text-align: center;
      font-weight: 700;
      padding: 3px 6px !important;
      font-size: 9.5px;
    }
    .celda-item {
      border-radius: 4px;
      padding: 3px 5px;
      margin-bottom: 2px;
      border-left: 3px solid #64748b;
      background: #f8fafc;
    }
    .celda-item:last-child { margin-bottom: 0; }
    .tipo-CLASE_REGULAR { background: #ffffff; border-left-color: #3b82f6; }
    .tipo-CO_DOCENCIA { background: #f3e8ff; border-left-color: #9333ea; }
    .tipo-AULA_RECURSOS { background: #d1fae5; border-left-color: #059669; }
    .tipo-ELECTIVO { background: #e0e7ff; border-left-color: #4f46e5; }
    .tipo-TRABAJO_COLABORATIVO { background: #e0f2fe; border-left-color: #0284c7; }
    .tipo-LEY_20903 { background: #fef3c7; border-left-color: #d97706; }
    .tipo-REUNION_COORDINACION, .tipo-ATENCION_APODERADOS { background: #f1f5f9; border-left-color: #475569; }
    .tipo-TRABAJO_PEDAGOGICO { background: #ccfbf1; border-left-color: #0d9488; }
    .tipo-CONSEJO_PROFESORES { background: #e0e7ff; border-left-color: #4338ca; font-weight: bold; }
    .asig-title { font-weight: 700; font-size: 10px; color: #0f172a; line-height: 1.15; }
    .asig-sub { font-size: 9px; color: #334155; margin-top: 1px; line-height: 1.15; }
    .desglose-wrapper {
      margin-top: 8px;
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 16px;
    }
    table.desglose-table {
      border-collapse: collapse;
      width: 340px;
      font-size: 10px;
    }
    table.desglose-table th {
      background: #a7d79b;
      color: #0f172a;
      font-weight: 800;
      text-align: left;
      padding: 4px 8px;
      border: 1px solid #1e293b;
      text-transform: uppercase;
    }
    table.desglose-table td {
      border: 1px solid #1e293b;
      padding: 3px 8px;
      font-weight: 600;
    }
    table.desglose-table tr.total-row td {
      font-weight: 800;
      background: #f1f5f9;
      font-size: 10.5px;
    }
    .firma-box {
      flex: 1;
      display: flex;
      justify-content: space-around;
      align-items: flex-end;
      height: 110px;
      padding-bottom: 8px;
      font-size: 10px;
      color: #334155;
    }
    .firma-line {
      border-top: 1px solid #334155;
      width: 180px;
      text-align: center;
      padding-top: 4px;
      font-weight: 600;
    }
  </style>
</head>
<body>
  <div class="no-print">
    <div>
      <strong>🖨️ Vista Previa de Impresión</strong> — ${tituloDoc} (${paginasHtml.length} hoja${paginasHtml.length > 1 ? 's' : ''})
    </div>
    <div>
      <button class="btn-print" onclick="window.print()">🖨️ Imprimir / Guardar PDF</button>
      <button class="btn-close" onclick="window.close()">✖ Cerrar</button>
    </div>
  </div>
  ${paginasHtml.join('\n')}
  <script>
    window.onload = function() {
      setTimeout(function() { window.print(); }, 250);
    };
  </script>
</body>
</html>`;

    win.document.open();
    win.document.write(htmlCompleto);
    win.document.close();
  };

  // Imprimir uno o varios Cursos específicos
  const handleImprimirCursos = (idsCursos: number[]) => {
    if (!data?.horarios || idsCursos.length === 0) return;

    const paginas: string[] = [];

    idsCursos.forEach((idCurso, idx) => {
      const cursoInfo = cursosDisponibles.find((c) => c.id === idCurso);
      if (!cursoInfo) return;

      const itemsCurso = data.horarios.filter(
        (h) =>
          (h.curso_id === idCurso || (h.cursos_ids && h.cursos_ids.includes(idCurso))) &&
          h.tipo_actividad !== 'AULA_RECURSOS'
      );
      const itemsAR = data.horarios.filter(
        (h) => h.curso_id === idCurso && h.tipo_actividad === 'AULA_RECURSOS'
      );

      // Determinar bloques aplicables a este curso
      const nom = cursoInfo.nombre.trim();
      const niv = cursoInfo.nivel;
      let bloquesCurso: string[] = BLOQUES_DIURNOS.slice(0, 9);
      let infoSalida = 'Lun a Jue: 08:00 - 16:10 | Viernes: 08:00 - 13:00';

      if (niv === 'EPJA') {
        bloquesCurso = BLOQUES_EPJA;
        infoSalida = 'Lunes a Viernes: 18:00 - 20:15 (Jornada Vespertina)';
      } else if (niv === 'Parvularia') {
        if (nom.toLowerCase().includes('pre')) {
          bloquesCurso = BLOQUES_DIURNOS.slice(6, 10);
          infoSalida = 'Jornada Tarde: 13:55 - 16:55';
        } else {
          bloquesCurso = BLOQUES_DIURNOS.slice(0, 6);
          infoSalida = 'Jornada Mañana: 08:00 - 13:10';
        }
      } else if (niv === 'Basica') {
        if (nom.startsWith('1°') || nom.startsWith('2°')) {
          bloquesCurso = BLOQUES_DIURNOS.slice(0, 6);
          infoSalida = 'Lun a Jue: 08:00 - 13:10 | Viernes: 08:00 - 13:00';
        } else {
          bloquesCurso = BLOQUES_DIURNOS.slice(0, 8);
          infoSalida = 'Lun a Jue: 08:00 - 15:25 | Viernes: 08:00 - 13:00';
        }
      }

      const filasHtml = bloquesCurso
        .map((bloque) => {
          const bNombre = bloque.split('(')[0].trim();
          const bHora = bloque.includes('(') ? bloque.split('(')[1].replace(')', '').trim() : '';

          let separadorSuperior = '';
          if (bloque.startsWith('Bloque 3')) {
            separadorSuperior = `<tr class="recreo-row"><td>09:30 - 09:50</td><td colspan="5">🔔 PRIMER RECREO (20 MINUTOS)</td></tr>`;
          } else if (bloque.startsWith('Bloque 5')) {
            separadorSuperior = `<tr class="recreo-row"><td>11:20 - 11:40</td><td colspan="5">🔔 SEGUNDO RECREO (20 MINUTOS)</td></tr>`;
          } else if (bloque.startsWith('Bloque 7') && !nom.toLowerCase().includes('pre')) {
            separadorSuperior = `<tr class="almuerzo-row"><td>13:10 - 13:55</td><td colspan="5">🍱 ALMUERZO INSTITUCIONAL (45 MINUTOS)</td></tr>`;
          }

          const celdasDias = DIAS_SEMANA.map((dia) => {
            const acts = itemsCurso.filter((x) => x.dia === dia && x.bloque === bloque);
            const ars = itemsAR.filter((x) => x.dia === dia && x.bloque === bloque);

            if (acts.length === 0 && ars.length === 0) {
              return `<td style="background:#f8fafc; color:#cbd5e1; text-align:center; vertical-align:middle;">—</td>`;
            }

            // Si es Banda Electiva, agrupar los electivos simultáneos en una sola tarjeta compacta
            const electivos = acts.filter((a) => a.tipo_actividad === 'ELECTIVO');
            const normales = acts.filter((a) => a.tipo_actividad !== 'ELECTIVO');

            const htmlNormales = normales
              .map(
                (a) => `
              <div class="celda-item tipo-${a.tipo_actividad}">
                <div class="asig-title">${a.asignatura || a.titulo}</div>
                <div class="asig-sub">👤 ${a.profesor_regular_nombre || ''}</div>
                ${a.profesor_pie_nombre
                    ? `<div class="asig-sub" style="color:#6b21a8; font-weight:700;">🤝 PIE: ${a.profesor_pie_nombre}</div>`
                    : ''
                  }
              </div>`
              )
              .join('');

            const htmlElectivos =
              electivos.length > 0
                ? `<div class="celda-item tipo-ELECTIVO">
                    <div class="asig-title">🎓 Plan Diferenciado (Electivos):</div>
                    ${electivos
                  .map(
                    (e) =>
                      `<div class="asig-sub">• <strong>${(e.titulo || '').replace('Electivo: ', '')}</strong> (${e.profesor_regular_nombre?.split(' ')[0] || ''
                      })</div>`
                  )
                  .join('')}
                  </div>`
                : '';

            const htmlAR = ars
              .map(
                (ar) => `
              <div class="celda-item tipo-AULA_RECURSOS">
                <div class="asig-sub" style="color:#065f46; font-weight:700;">🏫 Apoyo AR: ${ar.profesor_regular_nombre || ar.profesor_pie_nombre || ''
                  }</div>
              </div>`
              )
              .join('');

            return `<td>${htmlNormales}${htmlElectivos}${htmlAR}</td>`;
          }).join('');

          return `${separadorSuperior}
            <tr>
              <td class="col-bloque">
                <div>${bNombre}</div>
                <div style="font-size:9px; color:#475569; font-weight:600;">${bHora}</div>
              </td>
              ${celdasDias}
            </tr>`;
        })
        .join('');

      const claseSalto = idx < idsCursos.length - 1 ? 'sheet page-break' : 'sheet';
      paginas.push(`
        <div class="${claseSalto}">
          <div class="header-box">
            <div style="display: flex; align-items: center; gap: 12px;">
              <img src="/Logo.png" alt="Logo Colegio" style="height: 48px; width: 48px; object-fit: contain; border-radius: 6px;" onerror="this.src='/logo.jpg'; this.onerror=null;" />
              <div>
                <h1 class="header-title">🏫 HORARIO DE CLASES — CURSO: ${cursoInfo.nombre.toUpperCase()}</h1>
                <div class="header-sub">Colegio A-Lafken • Nivel: ${cursoInfo.nivel} • ${infoSalida}</div>
              </div>
            </div>
            <div class="badge-meta">
              Total Bloques: ${itemsCurso.filter((x) => x.tipo_actividad !== 'ELECTIVO').length + (itemsCurso.some((x) => x.tipo_actividad === 'ELECTIVO') ? 6 : 0)} blq/sem
            </div>
          </div>
          <table class="timetable">
            <thead>
              <tr>
                <th style="width:118px;">Bloque / Hora</th>
                ${DIAS_SEMANA.map((d) => `<th>${d}</th>`).join('')}
              </tr>
            </thead>
            <tbody>
              ${filasHtml}
            </tbody>
          </table>
          <div class="desglose-wrapper" style="margin-top:14px;">
            <div style="font-size:9.5px; color:#475569;">
              <strong>Convenciones:</strong> 🤝 Co-Docencia PIE en aula • 🏫 Atención en Aula de Recursos (AR) • 🎓 Electivos simultáneos 3° y 4° Medio.
            </div>
            <div class="firma-box" style="height:45px;">
              <div class="firma-line">Profesor(a) Jefe</div>
              <div class="firma-line">UTP / Dirección</div>
            </div>
          </div>
        </div>
      `);
    });

    abrirDocumentoImpresion(
      idsCursos.length === 1
        ? `Horario Curso ${cursosDisponibles.find((c) => c.id === idsCursos[0])?.nombre || ''}`
        : `Horarios de Cursos (${idsCursos.length})`,
      paginas
    );
  };

  // Imprimir uno o varios Profesores específicos (con su tabla DESGLOSE CARGA HORARIA)
  const handleImprimirProfesores = (idsProfs: number[]) => {
    if (!data?.horarios || idsProfs.length === 0) return;

    const paginas: string[] = [];

    idsProfs.forEach((idProf, idx) => {
      const profBasic = profesoresDisponibles.find((p) => p.id === idProf);
      const profFull = profesoresCompletos.find((p) => p.id === idProf);
      const nombreProf = profFull?.nombre || profBasic?.nombre || `Docente #${idProf}`;
      const esPie = profFull ? profFull.tipo === 'PIE' : profBasic?.esPie || false;

      const itemsProf = data.horarios.filter(
        (h) => h.profesor_regular_id === idProf || h.profesor_pie_id === idProf
      );

      // Determinar si el profesor tiene bloques en EPJA, Bloque 10 o Consejo de Profesores
      const tieneEpja = itemsProf.some((h) => h.bloque.includes('EPJA'));
      const tieneBloque10 = itemsProf.some((h) => h.bloque.includes('Bloque 10'));
      const tieneConsejo = itemsProf.some((h) => h.bloque.includes('Consejo'));
      const bloquesProf = [
        ...BLOQUES_DIURNOS.slice(0, tieneBloque10 ? 10 : 9),
        ...(tieneConsejo ? [BLOQUE_CONSEJO_PROFESORES] : []),
        ...(tieneEpja ? BLOQUES_EPJA : []),
      ];

      const filasHtml = bloquesProf
        .map((bloque) => {
          const bNombre = bloque.split('(')[0].trim();
          const bHora = bloque.includes('(') ? bloque.split('(')[1].replace(')', '').trim() : '';

          let separadorSuperior = '';
          if (bloque.startsWith('Bloque 3')) {
            separadorSuperior = `<tr class="recreo-row"><td>09:30 - 09:50</td><td colspan="5">🔔 PRIMER RECREO (20 MINUTOS)</td></tr>`;
          } else if (bloque.startsWith('Bloque 5')) {
            separadorSuperior = `<tr class="recreo-row"><td>11:20 - 11:40</td><td colspan="5">🔔 SEGUNDO RECREO (20 MINUTOS)</td></tr>`;
          } else if (bloque.startsWith('Bloque 7')) {
            separadorSuperior = `<tr class="almuerzo-row"><td>13:10 - 13:55</td><td colspan="5">🍱 ALMUERZO INSTITUCIONAL (45 MINUTOS)</td></tr>`;
          } else if (bloque.includes('Consejo')) {
            separadorSuperior = `<tr class="recreo-row" style="background:#e0e7ff !important; color:#312e81; font-weight:bold;"><td>16:30 - 18:30</td><td colspan="5">🏛️ CONSEJO DE PROFESORES • REUNIÓN GENERAL DOCENTE (MARTES)</td></tr>`;
          } else if (bloque.includes('Bloque 11 EPJA')) {
            separadorSuperior = `<tr class="recreo-row" style="background:#1e293b !important; color:#fde68a;"><td>18:00 - 20:15</td><td colspan="5">🌙 JORNADA VESPERTINA — EPJA</td></tr>`;
          }

          const celdasDias = DIAS_SEMANA.map((dia) => {
            const acts = itemsProf.filter((x) => x.dia === dia && x.bloque === bloque);
            if (acts.length === 0) {
              return `<td style="background:#f8fafc; color:#cbd5e1; text-align:center; vertical-align:middle;">—</td>`;
            }

            const htmlActs = acts
              .map((a) => {
                let etiquetaCurso = a.curso_nombre && !a.curso_nombre.includes('Sin curso') ? a.curso_nombre : '';
                let subInfo = '';
                if (a.tipo_actividad === 'CO_DOCENCIA') {
                  subInfo =
                    a.profesor_pie_id === idProf
                      ? `Co-Docencia con: ${a.profesor_regular_nombre || ''}`
                      : `PIE: ${a.profesor_pie_nombre || ''}`;
                } else if (a.tipo_actividad === 'AULA_RECURSOS') {
                  subInfo = 'Aula de Recursos (AR)';
                } else if (a.tipo_actividad === 'TRABAJO_COLABORATIVO') {
                  subInfo = 'Equipo Colaborativo Dec. 170';
                }

                return `
                  <div class="celda-item tipo-${a.tipo_actividad}">
                    <div class="asig-title">
                      ${etiquetaCurso ? `<span style="color:#1e40af;">[${etiquetaCurso}]</span> ` : ''}${a.asignatura || a.titulo
                  }
                    </div>
                    ${subInfo ? `<div class="asig-sub">${subInfo}</div>` : ''}
                  </div>`;
              })
              .join('');

            return `<td>${htmlActs}</td>`;
          }).join('');

          return `${separadorSuperior}
            <tr>
              <td class="col-bloque">
                <div>${bNombre}</div>
                <div style="font-size:9px; color:#475569; font-weight:600;">${bHora}</div>
              </td>
              ${celdasDias}
            </tr>`;
        })
        .join('');

      // Construir tabla oficial DESGLOSE CARGA HORARIA (en horas y minutos)
      let tablaDesgloseHtml = '';
      if (incluirDesgloseProf && profFull) {
        const minLectivos =
          profFull.minutos_lectivos_manual != null
            ? profFull.minutos_lectivos_manual
            : profFull.minutos_aula_asignados || 0;
        const minLey = profFull.minutos_ley_20903 ?? (profFull.horas_ley_20903 || 0) * 45;
        const minCoord = profFull.minutos_coordinacion ?? (profFull.horas_coordinacion || 0) * 45;
        const minReunion = profFull.minutos_reunion_pie ?? (profFull.horas_atencion_apoderados || 0) * 45;
        const minTrabPed = profFull.minutos_trabajo_pedagogico ?? (profFull.horas_trabajo_pedagogico || 0) * 45;
        const minColab =
          (profFull.minutos_colaborativo_pie || 0) > 0
            ? profFull.minutos_colaborativo_pie || 0
            : profFull.minutos_colaborativo_calculados || 0;
        const minRecreo = profFull.minutos_recreo ?? 170;
        const totalMin = minLectivos + minLey + minCoord + minReunion + minTrabPed + minColab + minRecreo;

        tablaDesgloseHtml = `
          <table class="desglose-table">
            <thead>
              <tr>
                <th colspan="2">DESGLOSE CARGA HORARIA</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>HORAS LECTIVAS</td>
                <td>${formatearMinutos(minLectivos)}</td>
              </tr>
              <tr>
                <td>LEY 20.903</td>
                <td>${formatearMinutos(minLey)}</td>
              </tr>
              <tr>
                <td>CONSEJO DE PROFESORES / COORDINACIÓN</td>
                <td>${formatearMinutos(minCoord)}</td>
              </tr>
              <tr>
                <td>${esPie ? 'REUNIÓN PIE' : 'ATENCIÓN APODERADOS / REUNIÓN'}</td>
                <td>${formatearMinutos(minReunion)}</td>
              </tr>
              <tr>
                <td>TRABAJO PEDAGÓGICO</td>
                <td>${formatearMinutos(minTrabPed)}</td>
              </tr>
              <tr>
                <td>COLABORATIVO PIE</td>
                <td>${formatearMinutos(minColab)}</td>
              </tr>
              <tr>
                <td>RECREO</td>
                <td>${formatearMinutos(minRecreo)}</td>
              </tr>
              <tr class="total-row">
                <td>TOTAL</td>
                <td>${formatearMinutos(totalMin)} (Contrato: ${profFull.horas_contrato}h)</td>
              </tr>
            </tbody>
          </table>
        `;
      }

      const claseSalto = idx < idsProfs.length - 1 ? 'sheet page-break' : 'sheet';
      paginas.push(`
        <div class="${claseSalto}">
          <div class="header-box">
            <div style="display: flex; align-items: center; gap: 12px;">
              <img src="/Logo.png" alt="Logo Colegio" style="height: 48px; width: 48px; object-fit: contain; border-radius: 6px;" onerror="this.src='/logo.jpg'; this.onerror=null;" />
              <div>
                <h1 class="header-title">👤 HORARIO DOCENTE — ${nombreProf.toUpperCase()}</h1>
                <div class="header-sub">
                  Colegio A-Lafken • ${esPie ? 'Educador(a) Diferencial PIE' : 'Docente de Aula Regular'} • Jornada: ${profFull?.jornada_laboral || 'COMPLETA'
        }
                </div>
              </div>
            </div>
            <div class="badge-meta">
              Contrato: ${profFull?.horas_contrato || 40} Horas Cronológicas
            </div>
          </div>
          <table class="timetable">
            <thead>
              <tr>
                <th style="width:118px;">Bloque / Hora</th>
                ${DIAS_SEMANA.map((d) => `<th>${d}</th>`).join('')}
              </tr>
            </thead>
            <tbody>
              ${filasHtml}
            </tbody>
          </table>
          <div class="desglose-wrapper">
            ${tablaDesgloseHtml}
            <div class="firma-box">
              <div class="firma-line">Firma Docente</div>
              <div class="firma-line">Firma UTP / Dirección</div>
            </div>
          </div>
        </div>
      `);
    });

    abrirDocumentoImpresion(
      idsProfs.length === 1
        ? `Horario Docente ${profesoresDisponibles.find((p) => p.id === idsProfs[0])?.nombre || ''}`
        : `Horarios Docentes (${idsProfs.length})`,
      paginas
    );
  };

  const renderBadgeNivel = (nivel?: string) => {
    switch (nivel) {
      case 'Parvularia':
        return (
          <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-full bg-pink-100 text-pink-800 border border-pink-200">
            🧸 Parvularia
          </span>
        );
      case 'Media':
        return (
          <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-full bg-blue-100 text-blue-800 border border-blue-200">
            Media
          </span>
        );
      case 'EPJA':
        return (
          <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-800 border border-amber-200">
            🌙 EPJA
          </span>
        );
      default:
        return (
          <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-200">
            Básica
          </span>
        );
    }
  };

  // Estilo visual según tipo de actividad
  const renderTarjetaActividad = (item: HorarioItemDetallado) => {
    switch (item.tipo_actividad) {
      // 1. BANDA ELECTIVA SIMULTÁNEA (3° Y 4° MEDIO)
      case 'ELECTIVO':
        return (
          <div
            key={item.id}
            className="rounded-xl p-2.5 bg-gradient-to-br from-indigo-50 via-purple-50/70 to-indigo-50 border border-indigo-300 shadow-sm ring-1 ring-indigo-200 hover:shadow-md transition-all"
          >
            <div className="flex items-center justify-between gap-1 mb-1">
              <span className="inline-flex items-center gap-1 text-[9px] font-extrabold text-indigo-950 bg-indigo-200/90 px-1.5 py-0.5 rounded uppercase tracking-wider">
                <span>🎓</span> Electivo Simultáneo
              </span>
              <span className="text-[9px] font-bold text-indigo-700 truncate max-w-[85px]">
                {item.curso_nombre || '3°/4° Medio'}
              </span>
            </div>
            <h4 className="text-xs font-bold text-indigo-950 leading-tight">
              {item.titulo?.replace('Electivo: ', '') || item.asignatura}
            </h4>
            <div className="mt-1.5 pt-1.5 border-t border-indigo-200/70 text-[10px] text-slate-700 flex items-center gap-1 truncate">
              <span>👤</span>
              <span className="font-semibold truncate">{item.profesor_regular_nombre}</span>
            </div>
          </div>
        );

      // 2. CO-DOCENCIA PIE
      case 'CO_DOCENCIA':
        return (
          <div
            key={item.id}
            className="rounded-xl p-2.5 bg-gradient-to-br from-purple-50 via-indigo-50/50 to-purple-50 border border-purple-300 shadow-sm ring-1 ring-purple-200 hover:shadow-md transition-all"
          >
            <div className="flex items-center justify-between gap-1 mb-1">
              <span className="font-bold text-xs text-purple-950 truncate">
                {item.curso_nombre}
              </span>
              {renderBadgeNivel(item.curso_nivel as string)}
            </div>
            <h4 className="text-xs font-bold text-slate-900 leading-tight">
              {item.asignatura}
            </h4>
            <div className="mt-1.5 pt-1.5 border-t border-purple-200/80 space-y-0.5">
              <span className="inline-flex items-center gap-1 text-[9px] font-bold text-purple-900 bg-purple-200/90 px-1.5 py-0.5 rounded">
                <span>🤝</span> Co-Docencia PIE
              </span>
              <div className="text-[10px] text-slate-700 truncate">
                👤 {item.profesor_regular_nombre}
              </div>
              <div className="text-[10px] font-semibold text-purple-950 truncate">
                ⭐ {item.profesor_pie_nombre}
              </div>
            </div>
          </div>
        );

      // 3. AULA DE RECURSOS (AR)
      case 'AULA_RECURSOS':
        return (
          <div
            key={item.id}
            className="rounded-xl p-2.5 bg-gradient-to-br from-emerald-50 to-teal-50 border border-emerald-300 shadow-sm ring-1 ring-emerald-200 hover:shadow-md transition-all"
          >
            <div className="flex items-center justify-between gap-1 mb-1">
              <span className="inline-flex items-center gap-1 text-[9px] font-bold text-emerald-900 bg-emerald-200/80 px-1.5 py-0.5 rounded">
                <span>🏫</span> Aula Recursos (AR)
              </span>
              <span className="text-[9px] font-semibold text-emerald-800">
                {item.curso_nombre}
              </span>
            </div>
            <h4 className="text-xs font-semibold text-emerald-950 mt-1">
              {item.titulo}
            </h4>
            <div className="mt-1 text-[10px] text-emerald-800 font-medium truncate">
              Educadora: {item.profesor_regular_nombre || item.profesor_pie_nombre}
            </div>
          </div>
        );

      // 4. TRABAJO COLABORATIVO (DECRETO 170)
      case 'TRABAJO_COLABORATIVO':
        return (
          <div
            key={item.id}
            className="rounded-xl p-2.5 bg-sky-100/90 border border-sky-300 shadow-sm ring-1 ring-sky-200 hover:shadow-md transition-all"
          >
            <span className="inline-flex items-center gap-1 text-[9px] font-extrabold text-sky-900 bg-sky-200/90 px-1.5 py-0.5 rounded uppercase tracking-wider">
              <span>👥</span> Colaborativo Dec. 170
            </span>
            <h4 className="text-xs font-bold text-sky-950 mt-1">
              {item.titulo?.replace('Colaborativo: ', '') || 'Planificación PIE / Docente'}
            </h4>
            <div className="mt-1 text-[10px] text-sky-900 space-y-0.5">
              {item.profesores_nombres && item.profesores_nombres.length > 0 ? (
                item.profesores_nombres.map((name, i) => (
                  <div key={i} className="truncate font-medium">
                    • {name}
                  </div>
                ))
              ) : (
                <div className="truncate font-medium">👤 {item.profesor_regular_nombre}</div>
              )}
            </div>
          </div>
        );

      // 5. LEY 20.903
      case 'LEY_20903':
        return (
          <div
            key={item.id}
            className="rounded-xl p-2.5 bg-amber-100/90 border border-amber-300 shadow-sm ring-1 ring-amber-200"
          >
            <span className="inline-flex items-center gap-1 text-[9px] font-extrabold text-amber-900 bg-amber-200/90 px-1.5 py-0.5 rounded uppercase tracking-wider">
              <span>📜</span> Ley 20.903
            </span>
            <h4 className="text-xs font-bold text-amber-950 mt-1">
              Horas No Lectivas
            </h4>
            <div className="mt-1 text-[10px] text-amber-900 font-medium truncate">
              {item.profesor_regular_nombre || item.titulo}
            </div>
          </div>
        );

      // 6. TRABAJO PEDAGÓGICO INSTITUCIONAL (PARVULARIA / RECEPCIÓN)
      case 'TRABAJO_PEDAGOGICO':
        return (
          <div
            key={item.id}
            className="rounded-xl p-2.5 bg-teal-50 border border-teal-300 shadow-sm ring-1 ring-teal-200"
          >
            <span className="inline-flex items-center gap-1 text-[9px] font-extrabold text-teal-900 bg-teal-200/90 px-1.5 py-0.5 rounded uppercase tracking-wider">
              <span>🛠️</span> Trabajo Pedagógico
            </span>
            <h4 className="text-xs font-bold text-teal-950 mt-1">
              {item.titulo}
            </h4>
            <div className="mt-1 text-[10px] text-teal-800 font-medium truncate">
              {item.profesor_regular_nombre || 'Docente'}
            </div>
          </div>
        );

      // 7. COORDINACIÓN / APODERADOS
      case 'REUNION_COORDINACION':
      case 'ATENCION_APODERADOS':
        return (
          <div
            key={item.id}
            className="rounded-xl p-2.5 bg-slate-100 border border-slate-300 shadow-sm"
          >
            <span className="inline-flex items-center gap-1 text-[9px] font-bold text-slate-700 bg-slate-200 px-1.5 py-0.5 rounded uppercase">
              {item.tipo_actividad === 'REUNION_COORDINACION' ? '🏛️ Coordinación' : '👪 Apoderados'}
            </span>
            <h4 className="text-xs font-semibold text-slate-900 mt-1">
              {item.titulo}
            </h4>
            <div className="mt-1 text-[10px] text-slate-600 font-medium truncate">
              {item.profesor_regular_nombre}
            </div>
          </div>
        );

      // 8. CONSEJO DE PROFESORES (INAMOVIBLE MARTES 16:30 - 18:30)
      case 'CONSEJO_PROFESORES':
        return (
          <div
            key={item.id}
            className="rounded-xl p-2.5 bg-gradient-to-br from-indigo-100 via-blue-50 to-indigo-100 border-2 border-indigo-500 shadow-sm ring-1 ring-indigo-300"
          >
            <div className="flex items-center justify-between gap-1 mb-1">
              <span className="inline-flex items-center gap-1 text-[9px] font-black text-indigo-950 bg-indigo-200/90 px-1.5 py-0.5 rounded uppercase tracking-wider">
                <span>🏛️</span> Consejo Docente
              </span>
              <span className="text-[9px] font-bold text-indigo-800 bg-white/80 px-1 rounded">
                Martes
              </span>
            </div>
            <h4 className="text-xs font-black text-indigo-950 leading-tight">
              Consejo de Profesores
            </h4>
            <div className="text-[10px] text-indigo-700 font-bold mt-1">
              🕒 16:30 - 18:30 • Inamovible
            </div>
            <div className="mt-1 text-[10px] text-slate-700 font-semibold truncate border-t border-indigo-200/70 pt-1">
              Planta Docente • {item.profesor_regular_nombre || 'General'}
            </div>
          </div>
        );

      // 8. CLASE REGULAR
      default:
        return (
          <div
            key={item.id}
            className="rounded-xl p-2.5 bg-white hover:bg-slate-50 border border-slate-200 shadow-xs hover:shadow transition-all"
          >
            <div className="flex items-center justify-between gap-1 mb-1">
              <span className="font-bold text-xs text-slate-800 truncate">
                {item.curso_nombre}
              </span>
              {renderBadgeNivel(item.curso_nivel as string)}
            </div>
            <h4 className="text-xs font-semibold text-slate-900 leading-tight">
              {item.asignatura}
            </h4>
            <div className="mt-1.5 text-[10px] text-slate-600 flex items-center gap-1 truncate">
              <span>👤</span>
              <span className="truncate">{item.profesor_regular_nombre}</span>
            </div>
          </div>
        );
    }
  };

  return (
    <div className="w-full max-w-7xl mx-auto p-4 md:p-6 space-y-6">
      {/* 1. ENCABEZADO PRINCIPAL Y HERRAMIENTAS */}
      <div className="bg-white rounded-2xl shadow-sm border border-slate-200 p-6 space-y-5">
        {/* Fila Superior: Título, Estado del Solver y Botones de Generación */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-3">
              <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
                Grilla de Horarios Escolares
              </h1>
              {data?.status && (
                <span
                  className={`px-3 py-1 text-xs font-semibold rounded-full border ${
                    data.status === 'OPTIMAL'
                      ? 'bg-emerald-50 text-emerald-700 border-emerald-300'
                      : data.status === 'FEASIBLE'
                      ? 'bg-blue-50 text-blue-700 border-blue-300'
                      : 'bg-rose-50 text-rose-700 border-rose-300'
                  }`}
                >
                  OR-Tools: {data.status}
                </span>
              )}
            </div>
            <p className="text-sm text-slate-500 mt-1 max-w-3xl">
              Generación algorítmica con CP-SAT: Parvularia (Kínder / Pre-Kínder), Co-docencia PIE sincrónica, Aula de Recursos, Electivos simultáneos (3°/4°), Colaborativo Dec. 170 y Ley 20.903.
            </p>
          </div>

          {/* Botones de Acción Principal: Generación y Optimización */}
          <div className="flex flex-wrap items-center gap-2.5 self-start lg:self-center shrink-0">
            {onGenerarHorario && (
              <button
                onClick={onGenerarHorario}
                disabled={isLoading}
                className="flex items-center gap-2 px-3.5 py-2 text-xs font-bold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 active:scale-95 rounded-xl shadow-xs transition-all disabled:opacity-50 cursor-pointer"
                title="Generar solución inicial en ~20 segundos"
              >
                <span>⚡</span>
                <span>Resolver Rápido (20s)</span>
              </button>
            )}
            {(onGenerarHorarioProfundo || onGenerarHorario) && (
              <button
                onClick={onGenerarHorarioProfundo || onGenerarHorario}
                disabled={isLoading}
                className="flex items-center gap-2 px-4 py-2 text-xs font-bold text-white bg-gradient-to-r from-indigo-600 via-purple-600 to-pink-600 hover:from-indigo-700 hover:to-pink-700 active:scale-95 rounded-xl shadow transition-all disabled:opacity-50 cursor-pointer"
                title="Explora miles de combinaciones durante 1 minuto para máxima optimización y confort"
              >
                <span>✨</span>
                <span>{isLoading ? 'Optimizando combinaciones...' : 'Optimización Profunda (1 min)'}</span>
              </button>
            )}
          </div>
        </div>

        {/* Fila Intermedia: Barra de Herramientas Oficiales y Documentos */}
        <div className="pt-4 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            {/* Botón Imprimir Horarios */}
            <button
              onClick={() => setMostrarModalImpresion(true)}
              disabled={!data?.horarios || data.horarios.length === 0}
              className="flex items-center gap-2 px-3.5 py-2 text-xs font-bold text-slate-800 bg-slate-50 hover:bg-slate-100 border border-slate-300 rounded-xl shadow-xs transition-all cursor-pointer disabled:opacity-40"
              title="Abrir centro de impresión selectiva por curso o por docente"
            >
              <span>🖨️</span>
              <span>Imprimir Horarios...</span>
            </button>

            {/* Botón Exportar Excel */}
            <button
              onClick={handleDescargarExcel}
              disabled={descargandoExcel || !data?.horarios || data.horarios.length === 0}
              className="flex items-center gap-2 px-3.5 py-2 text-xs font-bold text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-300 rounded-xl shadow-xs transition-all cursor-pointer disabled:opacity-40"
              title="Descargar libro Excel institucional con todas las grillas de cursos, profesores, sábana general y Ley 20.903"
            >
              <span>📗</span>
              <span>{descargandoExcel ? 'Generando Excel...' : 'Exportar a Excel (.xlsx)'}</span>
            </button>

            {/* Botón Versiones de Horario */}
            <button
              onClick={() => setMostrarModalPerfiles(true)}
              className="flex items-center gap-2 px-3.5 py-2 text-xs font-bold text-indigo-800 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 rounded-xl shadow-xs transition-all cursor-pointer"
              title="Guardar versiones, rotar horarios o restaurar escenarios anteriores"
            >
              <span>🗂️</span>
              <span>Versiones de Horario</span>
            </button>

            {/* Auditoría de Confort */}
            {onVerAuditoriaVentanas && (
              <button
                onClick={onVerAuditoriaVentanas}
                disabled={!data?.horarios || data.horarios.length === 0}
                className="flex items-center gap-2 px-3.5 py-2 text-xs font-bold text-amber-900 bg-amber-50 hover:bg-amber-100 border border-amber-300 rounded-xl shadow-xs transition-all cursor-pointer disabled:opacity-40"
                title="Auditoría de confort de docentes y compactación de ventanas"
              >
                <span>🧘</span>
                <span>Confort & Ventanas</span>
              </button>
            )}
          </div>

          {/* Botón Cargar Demo */}
          {onSeedDemo && (
            <button
              onClick={onSeedDemo}
              disabled={isLoading}
              className="px-3.5 py-2 text-xs font-medium text-slate-600 bg-slate-50 hover:bg-slate-100 hover:text-slate-900 rounded-xl border border-slate-200 transition-colors disabled:opacity-40 cursor-pointer"
            >
              🌱 Recargar Demo
            </button>
          )}
        </div>

        {/* Fila Inferior: Tiras de Métricas de Actividades */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 pt-4 border-t border-slate-100">
          <div className="bg-slate-50/80 p-2.5 rounded-xl border border-slate-200/70">
            <span className="text-[10px] font-bold text-slate-500 uppercase block">Clases Regulares</span>
            <div className="text-lg font-bold text-slate-800 mt-0.5">{metricas.regulares}</div>
            <span className="text-[9px] text-slate-400">Docente titular solo</span>
          </div>

          <div className="bg-purple-50/80 p-2.5 rounded-xl border border-purple-200">
            <span className="text-[10px] font-bold text-purple-800 uppercase flex items-center gap-1">
              <span>🤝</span> Co-Docencia
            </span>
            <div className="text-lg font-bold text-purple-950 mt-0.5">{metricas.coDocencia}</div>
            <span className="text-[9px] text-purple-700 font-medium">Regular + PIE juntos</span>
          </div>

          <div className="bg-emerald-50/80 p-2.5 rounded-xl border border-emerald-200">
            <span className="text-[10px] font-bold text-emerald-800 uppercase flex items-center gap-1">
              <span>🏫</span> Aula Recursos
            </span>
            <div className="text-lg font-bold text-emerald-950 mt-0.5">{metricas.ar}</div>
            <span className="text-[9px] text-emerald-700 font-medium">Atención NEE en grupo</span>
          </div>

          <div className="bg-indigo-50/80 p-2.5 rounded-xl border border-indigo-200">
            <span className="text-[10px] font-bold text-indigo-800 uppercase flex items-center gap-1">
              <span>🎓</span> Electivos
            </span>
            <div className="text-lg font-bold text-indigo-950 mt-0.5">{metricas.electivos}</div>
            <span className="text-[9px] text-indigo-700 font-medium">3° y 4° simultáneo</span>
          </div>

          <div className="bg-sky-50/80 p-2.5 rounded-xl border border-sky-200">
            <span className="text-[10px] font-bold text-sky-800 uppercase flex items-center gap-1">
              <span>👥</span> Colaborativo
            </span>
            <div className="text-lg font-bold text-sky-950 mt-0.5">{metricas.colab}</div>
            <span className="text-[9px] text-sky-700 font-medium">Dec. 170 (sin alumnos)</span>
          </div>

          <div className="bg-amber-50/80 p-2.5 rounded-xl border border-amber-200">
            <span className="text-[10px] font-bold text-amber-800 uppercase flex items-center gap-1">
              <span>📜</span> Ley 20.903
            </span>
            <div className="text-lg font-bold text-amber-950 mt-0.5">{metricas.noLectivas}</div>
            <span className="text-[9px] text-amber-700 font-medium">No lectivas inst.</span>
          </div>
        </div>
      </div>

      {/* 2. PANEL DE FILTROS Y NAVEGACIÓN */}
      <div className="bg-white rounded-2xl shadow-sm border border-slate-200 p-5 space-y-4">
        {/* Grilla de 4 Filtros Principales */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {/* Filtro 1: Nivel Educativo */}
          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-bold text-slate-700">Nivel Educativo:</label>
            <select
              value={nivelFiltro}
              onChange={(e) => {
                setNivelFiltro(e.target.value);
                setCursoFiltro('todos');
              }}
              className="text-xs bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500 font-semibold"
            >
              <option value="todos">Todos los Niveles</option>
              <option value="Parvularia">🧸 Parvularia (Kínder / Pre-Kínder)</option>
              <option value="Basica">🎒 Educación Básica</option>
              <option value="Media">🎓 Educación Media</option>
              <option value="EPJA">🌙 Educación Adultos (EPJA)</option>
            </select>
          </div>

          {/* Filtro 2: Curso */}
          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-bold text-slate-700">🏫 Curso:</label>
            <select
              value={cursoFiltro}
              onChange={(e) => setCursoFiltro(e.target.value)}
              className="text-xs bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500 font-medium"
            >
              <option value="todos">Todos los Cursos</option>
              {cursosDisponibles
                .filter((c) => nivelFiltro === 'todos' || c.nivel === nivelFiltro)
                .map((c) => (
                  <option key={c.id} value={c.id.toString()}>
                    {c.nombre} ({c.nivel})
                  </option>
                ))}
              <option value="no_lectivas">Solo Horas No Lectivas Institucionales</option>
            </select>
          </div>

          {/* Filtro 3: Docente */}
          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-bold text-slate-700">👤 Horario Personal Docente:</label>
            <select
              value={profesorFiltro}
              onChange={(e) => setProfesorFiltro(e.target.value)}
              className="text-xs bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500 font-semibold"
            >
              <option value="todos">Vista General de Toda la Escuela</option>
              {profesoresDisponibles.map((p) => (
                <option key={p.id} value={p.id.toString()}>
                  {p.nombre} {p.esPie ? '(Docente PIE)' : '(Docente Titular)'}
                </option>
              ))}
            </select>
          </div>

          {/* Filtro 4: Tipo de Actividad */}
          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-bold text-slate-700">Tipo de Actividad:</label>
            <select
              value={tipoActividadFiltro}
              onChange={(e) => setTipoActividadFiltro(e.target.value)}
              className="text-xs bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500 font-medium"
            >
              <option value="todos">Todas las Actividades</option>
              <option value="ELECTIVO">Solo Electivos Simultáneos (3°/4°)</option>
              <option value="CO_DOCENCIA">Solo Co-Docencia PIE</option>
              <option value="AULA_RECURSOS">Solo Aula de Recursos (AR)</option>
              <option value="TRABAJO_COLABORATIVO">Solo Trabajo Colaborativo</option>
              <option value="LEY_20903">Solo Ley 20.903</option>
              <option value="TRABAJO_PEDAGOGICO">Solo Trabajo Pedagógico</option>
              <option value="CLASE_REGULAR">Solo Clases Regulares</option>
            </select>
          </div>
        </div>

        {/* Banner Dinámico de Contexto Activo (Aparece cuando hay un Curso o Docente seleccionado) */}
        {(cursoFiltro !== 'todos' || profesorFiltro !== 'todos') && (
          <div className="bg-indigo-50/90 border border-indigo-200 rounded-xl p-3 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-2">
              <span className="text-base">🎯</span>
              <div>
                <span className="font-bold text-indigo-950">Visualización Enfocada: </span>
                {cursoFiltro !== 'todos' && cursoFiltro !== 'no_lectivas' && (
                  <span className="text-indigo-800">
                    Curso <strong>{cursosDisponibles.find((c) => c.id.toString() === cursoFiltro)?.nombre || cursoFiltro}</strong>
                  </span>
                )}
                {cursoFiltro === 'no_lectivas' && (
                  <span className="text-indigo-800 font-medium">Bloques No Lectivos Institucionales</span>
                )}
                {cursoFiltro !== 'todos' && profesorFiltro !== 'todos' && <span> • </span>}
                {profesorFiltro !== 'todos' && (
                  <span className="text-indigo-800">
                    Docente <strong>{profesoresDisponibles.find((p) => p.id.toString() === profesorFiltro)?.nombre || profesorFiltro}</strong>
                  </span>
                )}
              </div>
            </div>

            <div className="flex items-center gap-2">
              {cursoFiltro !== 'todos' && cursoFiltro !== 'no_lectivas' && (
                <button
                  onClick={() => handleImprimirCursos([Number(cursoFiltro)])}
                  className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-lg shadow-xs transition-colors flex items-center gap-1.5 cursor-pointer"
                >
                  <span>🖨️</span>
                  <span>Imprimir este Curso</span>
                </button>
              )}
              {profesorFiltro !== 'todos' && (
                <button
                  onClick={() => handleImprimirProfesores([Number(profesorFiltro)])}
                  className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-lg shadow-xs transition-colors flex items-center gap-1.5 cursor-pointer"
                >
                  <span>🖨️</span>
                  <span>Imprimir este Docente</span>
                </button>
              )}
              <button
                onClick={() => {
                  setCursoFiltro('todos');
                  setProfesorFiltro('todos');
                }}
                className="px-3 py-1.5 bg-white hover:bg-slate-100 text-slate-700 font-medium rounded-lg border border-slate-300 transition-colors cursor-pointer"
              >
                ✕ Ver Todo
              </button>
            </div>
          </div>
        )}

        {/* Fila de Segmentación por Días y Franjas Horarias */}
        <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3 text-xs bg-slate-50/70 p-3 rounded-xl border border-slate-200/70">
          {/* Segmentador Días */}
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-bold text-slate-600 text-[11px] uppercase mr-1">📅 Día:</span>
            <button
              onClick={() => setDiaFiltro('todos')}
              className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                diaFiltro === 'todos'
                  ? 'bg-indigo-600 text-white shadow-2xs'
                  : 'bg-white text-slate-700 hover:bg-slate-200 border border-slate-200'
              }`}
            >
              Semana Completa
            </button>
            {DIAS_SEMANA.map((d) => (
              <button
                key={d}
                onClick={() => setDiaFiltro(d)}
                className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                  diaFiltro === d
                    ? 'bg-indigo-600 text-white shadow-2xs font-bold'
                    : 'bg-white text-slate-700 hover:bg-slate-200 border border-slate-200'
                }`}
              >
                {d}
              </button>
            ))}
          </div>

          {/* Segmentador Franja Horaria */}
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-bold text-slate-600 text-[11px] uppercase mr-1">🕒 Franja:</span>
            <button
              onClick={() => setJornadaFiltro('todas')}
              className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                jornadaFiltro === 'todas'
                  ? 'bg-slate-800 text-white shadow-2xs'
                  : 'bg-white text-slate-700 hover:bg-slate-200 border border-slate-200'
              }`}
            >
              Todos
            </button>
            <button
              onClick={() => setJornadaFiltro('manana')}
              className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                jornadaFiltro === 'manana'
                  ? 'bg-emerald-600 text-white font-bold shadow-2xs'
                  : 'bg-white text-slate-700 hover:bg-slate-200 border border-slate-200'
              }`}
            >
              Mañana (1 a 6)
            </button>
            <button
              onClick={() => setJornadaFiltro('tarde')}
              className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                jornadaFiltro === 'tarde'
                  ? 'bg-purple-600 text-white font-bold shadow-2xs'
                  : 'bg-white text-slate-700 hover:bg-slate-200 border border-slate-200'
              }`}
            >
              Tarde (7 a 10)
            </button>
            <button
              onClick={() => setJornadaFiltro('epja')}
              className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                jornadaFiltro === 'epja'
                  ? 'bg-amber-600 text-white font-bold shadow-2xs'
                  : 'bg-white text-slate-700 hover:bg-slate-200 border border-slate-200'
              }`}
            >
              🌙 EPJA (11-12)
            </button>
          </div>
        </div>

        {/* Convenciones / Leyenda Visual */}
        <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs">
          <span className="font-bold text-slate-500 text-[11px] uppercase">Convenciones:</span>
          <div className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-pink-500 ring-2 ring-pink-200" />
            <span className="text-slate-700 font-medium">Parvularia</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-indigo-500 ring-2 ring-indigo-200" />
            <span className="text-slate-700 font-medium">Electivo 3°/4°</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-purple-500 ring-2 ring-purple-200" />
            <span className="text-slate-700 font-medium">Co-docencia PIE</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 ring-2 ring-emerald-200" />
            <span className="text-slate-700 font-medium">Aula Recursos</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-sky-500 ring-2 ring-sky-200" />
            <span className="text-slate-700 font-medium">Colaborativo Dec. 170</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-amber-500 ring-2 ring-amber-200" />
            <span className="text-slate-700 font-medium">Ley 20.903</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-teal-500 ring-2 ring-teal-200" />
            <span className="text-slate-700 font-medium">Trabajo Pedagógico</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-slate-300" />
            <span className="text-slate-600">Clase Regular</span>
          </div>
        </div>
      </div>

      {/* Tabla Visual Matricial de Horarios */}
      <div className="bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left min-w-[950px]">
            {/* Días en Columnas */}
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200">
                <th className="py-3 px-3 text-xs font-bold text-slate-500 uppercase tracking-wider w-44 bg-slate-100/70 border-r border-slate-200 text-center">
                  Bloque / Horario
                </th>
                {diasVisibles.map((dia) => (
                  <th
                    key={dia}
                    className="py-3 px-4 text-xs font-bold text-slate-700 uppercase tracking-wider text-center border-r last:border-r-0 border-slate-200"
                  >
                    {dia}
                  </th>
                ))}
              </tr>
            </thead>

            {/* Bloques en Filas con Recreos y Almuerzo Institucional */}
            <tbody className="divide-y divide-slate-200">
              {bloquesVisibles.map((bloque, index) => {
                const esBloque3 = bloque.startsWith('Bloque 3');
                const esBloque5 = bloque.startsWith('Bloque 5');
                const esBloque7 = bloque.startsWith('Bloque 7');
                const esConsejo = bloque.includes('Consejo');
                const esPrimerEpja = bloque.includes('Bloque 11 EPJA');

                return (
                  <React.Fragment key={bloque}>
                    {/* 1. PRIMER RECREO DE LA MAÑANA (09:30 - 09:50) */}
                    {esBloque3 && (
                      <tr className="bg-gradient-to-r from-emerald-50 via-teal-50 to-emerald-50 border-y-2 border-emerald-300">
                        <td className="py-2.5 px-3 text-center bg-emerald-100/80 border-r border-emerald-300">
                          <span className="font-black text-emerald-950 text-xs block">09:30 - 09:50</span>
                          <span className="text-[10px] font-bold text-emerald-700 bg-white/80 px-1.5 py-0.5 rounded">20 MIN</span>
                        </td>
                        <td colSpan={diasVisibles.length} className="py-2.5 px-4 text-center">
                          <div className="flex items-center justify-center gap-2 text-xs font-bold text-emerald-900 tracking-wide uppercase">
                            <span>🔔</span>
                            <span>Primer Recreo — Rutina, Hábitos y Pausa Pedagógica</span>
                            <span className="text-[10px] lowercase text-emerald-700 bg-emerald-200/80 px-2 py-0.5 rounded-full font-semibold">
                              recreo estudiantes y docentes
                            </span>
                          </div>
                        </td>
                      </tr>
                    )}

                    {/* 2. SEGUNDO RECREO DE LA MAÑANA (11:20 - 11:40) */}
                    {esBloque5 && (
                      <tr className="bg-gradient-to-r from-emerald-50 via-teal-50 to-emerald-50 border-y-2 border-emerald-300">
                        <td className="py-2.5 px-3 text-center bg-emerald-100/80 border-r border-emerald-300">
                          <span className="font-black text-emerald-950 text-xs block">11:20 - 11:40</span>
                          <span className="text-[10px] font-bold text-emerald-700 bg-white/80 px-1.5 py-0.5 rounded">20 MIN</span>
                        </td>
                        <td colSpan={diasVisibles.length} className="py-2.5 px-4 text-center">
                          <div className="flex items-center justify-center gap-2 text-xs font-bold text-emerald-900 tracking-wide uppercase">
                            <span>🔔</span>
                            <span>Segundo Recreo — Recreo Libre, Juegos y Hábitos de Higiene</span>
                            <span className="text-[10px] lowercase text-emerald-700 bg-emerald-200/80 px-2 py-0.5 rounded-full font-semibold">
                              recreo general
                            </span>
                          </div>
                        </td>
                      </tr>
                    )}

                    {/* 3. ALMUERZO INSTITUCIONAL Y CAMBIO DE JORNADA (13:10 - 13:55) */}
                    {esBloque7 && (
                      <tr className="bg-gradient-to-r from-rose-100 via-pink-100 to-rose-100 border-y-2 border-rose-300 shadow-xs">
                        <td className="py-3 px-3 text-center bg-rose-200/90 border-r border-rose-300">
                          <span className="font-black text-rose-950 text-xs block">13:10 - 13:55</span>
                          <span className="text-[10px] font-bold text-rose-800 bg-white/80 px-1.5 py-0.5 rounded">45 MIN</span>
                        </td>
                        <td colSpan={diasVisibles.length} className="py-3 px-4 text-center">
                          <div className="flex flex-col sm:flex-row items-center justify-center gap-2 text-xs font-black text-rose-950 tracking-wide uppercase">
                            <div className="flex items-center gap-2">
                              <span className="text-base">🍱</span>
                              <span>Almuerzo Institucional & Cambio de Jornada</span>
                            </div>
                            <span className="text-[10px] normal-case font-bold text-rose-800 bg-rose-200/90 px-2.5 py-0.5 rounded-full border border-rose-300">
                              Salida Kínder (Mañana 08:00 - 13:10) ➔ Recepción Pre-Kínder (Tarde 13:50 - 18:00)
                            </span>
                          </div>
                        </td>
                      </tr>
                    )}

                    {/* 4. CONSEJO DE PROFESORES (MARTES 16:30 - 18:30) */}
                    {esConsejo && (
                      <tr className="bg-gradient-to-r from-indigo-900 via-blue-900 to-indigo-900 text-white border-y-2 border-indigo-400">
                        <td className="py-2.5 px-3 text-center bg-indigo-950 border-r border-indigo-700">
                          <span className="font-extrabold text-indigo-200 text-xs block">16:30 - 18:30</span>
                          <span className="text-[10px] font-bold text-amber-300 bg-indigo-900/80 px-1.5 py-0.5 rounded">MARTES</span>
                        </td>
                        <td
                          colSpan={diasVisibles.length}
                          className="py-2.5 px-4 text-xs font-bold uppercase tracking-wider text-center bg-gradient-to-r from-indigo-950 via-indigo-900 to-indigo-950 shadow-inner"
                        >
                          <div className="flex items-center justify-center gap-2">
                            <span>🏛️</span>
                            <span>Consejo de Profesores • Bloque Institucional Inamovible (Solo Planta Docente)</span>
                          </div>
                        </td>
                      </tr>
                    )}

                    {/* 5. DIVISOR VISUAL PARA JORNADA VESPERTINA EPJA */}
                    {esPrimerEpja && (
                      <tr className="bg-slate-800 text-amber-300 border-y-2 border-amber-400">
                        <td className="py-2.5 px-3 text-center bg-slate-900 border-r border-slate-700">
                          <span className="font-extrabold text-amber-300 text-xs block">18:00 - 20:15</span>
                          <span className="text-[10px] font-bold text-amber-400/80">NOCTURNO</span>
                        </td>
                        <td
                          colSpan={diasVisibles.length}
                          className="py-2.5 px-4 text-xs font-bold uppercase tracking-wider text-center bg-gradient-to-r from-slate-900 via-slate-800 to-slate-900 shadow-inner"
                        >
                          <div className="flex items-center justify-center gap-2">
                            <span>🌙</span>
                            <span>Jornada Vespertina — EPJA (Educación de Jóvenes y Adultos: 18:00 - 20:15)</span>
                          </div>
                        </td>
                      </tr>
                    )}

                    <tr className={index % 2 === 0 ? 'bg-white' : 'bg-slate-50/30'}>
                      {/* Etiqueta del Bloque */}
                      <td className="py-3 px-3 text-xs font-medium text-slate-600 bg-slate-50/80 border-r border-slate-200 text-center align-middle whitespace-pre-line">
                        <span className="font-bold text-slate-800 block text-xs">
                          {bloque.split('(')[0].trim()}
                        </span>
                        <span className="text-[10px] text-slate-400 font-mono">
                          {bloque.includes('(') ? `(${bloque.split('(')[1]}` : ''}
                        </span>
                      </td>

                      {/* Celdas para cada Día Visible */}
                      {diasVisibles.map((dia) => {
                        const actividades = matrizHorario[dia]?.[bloque] || [];

                        return (
                          <td
                            key={dia}
                            className="p-2 border-r last:border-r-0 border-slate-200 align-top min-w-[170px] min-h-28"
                          >
                            {actividades.length === 0 ? (
                              <div className="h-full min-h-[50px] w-full rounded-xl border border-dashed border-slate-100 flex items-center justify-center p-2 text-slate-300 text-[11px] font-light">
                                {esConsejo && dia !== 'Martes' ? '—' : 'Disponible'}
                              </div>
                            ) : (
                              <div className="space-y-2">
                                {actividades.map((item) => renderTarjetaActividad(item))}
                              </div>
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>


      {/* Modal Flotante: Centro de Impresión Oficial de Horarios */}
      {mostrarModalImpresion && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-150">
            {/* Encabezado del Modal */}
            <div className="p-5 border-b border-slate-200 flex items-center justify-between bg-slate-50">
              <div className="flex items-center gap-3">
                <span className="text-2xl">🖨️</span>
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    Centro de Impresión de Horarios
                  </h3>
                  <p className="text-xs text-slate-500">
                    Exporta o imprime en 1 hoja horizontal por curso o por docente
                  </p>
                </div>
              </div>
              <button
                onClick={() => setMostrarModalImpresion(false)}
                className="w-8 h-8 rounded-full flex items-center justify-center text-slate-400 hover:text-slate-700 hover:bg-slate-200 transition-colors cursor-pointer text-sm font-bold"
              >
                ✕
              </button>
            </div>

            {/* Pestañas de Modo (Cursos vs Profesores) */}
            <div className="px-5 pt-4 pb-2 flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100">
              <div className="flex items-center gap-2 bg-slate-100 p-1 rounded-xl">
                <button
                  onClick={() => {
                    setModoImpresion('curso');
                    setBusquedaImpresion('');
                  }}
                  className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                    modoImpresion === 'curso'
                      ? 'bg-white text-indigo-700 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  🏫 Por Curso ({cursosDisponibles.length})
                </button>
                <button
                  onClick={() => {
                    setModoImpresion('profesor');
                    setBusquedaImpresion('');
                  }}
                  className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                    modoImpresion === 'profesor'
                      ? 'bg-white text-indigo-700 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  👤 Por Docente ({profesoresDisponibles.length})
                </button>
              </div>

              {/* Botones de Acción Masiva */}
              <div className="flex flex-wrap items-center gap-2">
                {modoImpresion === 'curso' ? (
                  <>
                    <button
                      onClick={() => setCursosSeleccionadosImp(cursosDisponibles.map((c) => c.id))}
                      className="px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors cursor-pointer"
                    >
                      Marcar Todos
                    </button>
                    {cursosSeleccionadosImp.length > 0 && (
                      <button
                        onClick={() => setCursosSeleccionadosImp([])}
                        className="px-2.5 py-1.5 text-xs font-medium text-rose-600 hover:text-rose-800 cursor-pointer"
                      >
                        Limpiar ({cursosSeleccionadosImp.length})
                      </button>
                    )}
                    <button
                      onClick={() => handleImprimirCursos(cursosSeleccionadosImp)}
                      disabled={cursosSeleccionadosImp.length === 0}
                      className="px-3.5 py-1.5 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 text-white text-xs font-bold rounded-lg shadow-xs transition-colors cursor-pointer"
                    >
                      🖨️ Imprimir Marcados ({cursosSeleccionadosImp.length})
                    </button>
                    <button
                      onClick={() => handleImprimirCursos(cursosDisponibles.map((c) => c.id))}
                      disabled={cursosDisponibles.length === 0}
                      className="px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white text-xs font-bold rounded-lg shadow-xs transition-colors cursor-pointer"
                    >
                      ⚡ Imprimir TODOS
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      onClick={() => setProfesoresSeleccionadosImp(profesoresDisponibles.map((p) => p.id))}
                      className="px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors cursor-pointer"
                    >
                      Marcar Todos
                    </button>
                    {profesoresSeleccionadosImp.length > 0 && (
                      <button
                        onClick={() => setProfesoresSeleccionadosImp([])}
                        className="px-2.5 py-1.5 text-xs font-medium text-rose-600 hover:text-rose-800 cursor-pointer"
                      >
                        Limpiar ({profesoresSeleccionadosImp.length})
                      </button>
                    )}
                    <button
                      onClick={() => handleImprimirProfesores(profesoresSeleccionadosImp)}
                      disabled={profesoresSeleccionadosImp.length === 0}
                      className="px-3.5 py-1.5 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 text-white text-xs font-bold rounded-lg shadow-xs transition-colors cursor-pointer"
                    >
                      🖨️ Imprimir Marcados ({profesoresSeleccionadosImp.length})
                    </button>
                    <button
                      onClick={() => handleImprimirProfesores(profesoresDisponibles.map((p) => p.id))}
                      disabled={profesoresDisponibles.length === 0}
                      className="px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white text-xs font-bold rounded-lg shadow-xs transition-colors cursor-pointer"
                    >
                      ⚡ Imprimir TODOS
                    </button>
                  </>
                )}
              </div>
            </div>

            {/* Barra de Filtro de Búsqueda y Opciones */}
            <div className="px-5 py-3 bg-slate-50/70 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3 text-xs">
              <input
                type="text"
                value={busquedaImpresion}
                onChange={(e) => setBusquedaImpresion(e.target.value)}
                placeholder={
                  modoImpresion === 'curso'
                    ? '🔍 Buscar curso (ej: 1° Básico, 2° Medio...)'
                    : '🔍 Buscar docente por nombre...'
                }
                className="text-xs bg-white border border-slate-300 rounded-lg px-3 py-1.5 text-slate-800 w-72 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />

              {modoImpresion === 'profesor' && (
                <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer select-none bg-emerald-50 border border-emerald-200 px-3 py-1.5 rounded-lg">
                  <input
                    type="checkbox"
                    checked={incluirDesgloseProf}
                    onChange={(e) => setIncluirDesgloseProf(e.target.checked)}
                    className="rounded text-emerald-600 focus:ring-emerald-500"
                  />
                  <span>Incluir desglose oficial de Carga Horaria (Ley 20.903)</span>
                </label>
              )}
            </div>

            {/* Listado con Scroll de Cursos o Docentes */}
            <div className="p-5 overflow-y-auto flex-1">
              {modoImpresion === 'curso' ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-2.5">
                  {cursosDisponibles
                    .filter(
                      (c) =>
                        !busquedaImpresion.trim() ||
                        c.nombre.toLowerCase().includes(busquedaImpresion.toLowerCase()) ||
                        c.nivel.toLowerCase().includes(busquedaImpresion.toLowerCase())
                    )
                    .map((c) => {
                      const seleccionado = cursosSeleccionadosImp.includes(c.id);
                      return (
                        <div
                          key={c.id}
                          className={`flex items-center justify-between p-2.5 rounded-xl border transition-all ${
                            seleccionado
                              ? 'bg-indigo-50/80 border-indigo-300 shadow-2xs'
                              : 'bg-white border-slate-200 hover:border-slate-300 hover:bg-slate-50'
                          }`}
                        >
                          <label className="flex items-center gap-2.5 flex-1 min-w-0 cursor-pointer select-none">
                            <input
                              type="checkbox"
                              checked={seleccionado}
                              onChange={(e) => {
                                if (e.target.checked) {
                                  setCursosSeleccionadosImp((prev) => [...prev, c.id]);
                                } else {
                                  setCursosSeleccionadosImp((prev) => prev.filter((id) => id !== c.id));
                                }
                              }}
                              className="rounded text-indigo-600 focus:ring-indigo-500"
                            />
                            <div className="truncate">
                              <div className="text-xs font-bold text-slate-900 truncate">{c.nombre}</div>
                              <div className="text-[10px] text-slate-500">{c.nivel}</div>
                            </div>
                          </label>
                          <button
                            onClick={() => handleImprimirCursos([c.id])}
                            title={`Imprimir solo ${c.nombre}`}
                            className="ml-2 px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold rounded-lg shadow-2xs transition-colors shrink-0 cursor-pointer"
                          >
                            🖨️
                          </button>
                        </div>
                      );
                    })}
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5">
                  {profesoresDisponibles
                    .filter(
                      (p) =>
                        !busquedaImpresion.trim() ||
                        p.nombre.toLowerCase().includes(busquedaImpresion.toLowerCase())
                    )
                    .map((p) => {
                      const seleccionado = profesoresSeleccionadosImp.includes(p.id);
                      return (
                        <div
                          key={p.id}
                          className={`flex items-center justify-between p-2.5 rounded-xl border transition-all ${
                            seleccionado
                              ? 'bg-indigo-50/80 border-indigo-300 shadow-2xs'
                              : 'bg-white border-slate-200 hover:border-slate-300 hover:bg-slate-50'
                          }`}
                        >
                          <label className="flex items-center gap-2.5 flex-1 min-w-0 cursor-pointer select-none">
                            <input
                              type="checkbox"
                              checked={seleccionado}
                              onChange={(e) => {
                                if (e.target.checked) {
                                  setProfesoresSeleccionadosImp((prev) => [...prev, p.id]);
                                } else {
                                  setProfesoresSeleccionadosImp((prev) => prev.filter((id) => id !== p.id));
                                }
                              }}
                              className="rounded text-indigo-600 focus:ring-indigo-500"
                            />
                            <div className="truncate">
                              <div className="text-xs font-bold text-slate-900 truncate">{p.nombre}</div>
                              <div className="text-[10px] text-slate-500">
                                {p.esPie ? '⭐ Educador(a) PIE' : '👤 Docente Titular'}
                              </div>
                            </div>
                          </label>
                          <button
                            onClick={() => handleImprimirProfesores([p.id])}
                            title={`Imprimir solo el horario de ${p.nombre}`}
                            className="ml-2 px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold rounded-lg shadow-2xs transition-colors shrink-0 cursor-pointer"
                          >
                            🖨️
                          </button>
                        </div>
                      );
                    })}
                </div>
              )}
            </div>

            {/* Pie del Modal */}
            <div className="p-4 border-t border-slate-200 bg-slate-50 flex items-center justify-between">
              <span className="text-xs text-slate-500">
                {modoImpresion === 'curso'
                  ? `${cursosSeleccionadosImp.length} de ${cursosDisponibles.length} cursos marcados`
                  : `${profesoresSeleccionadosImp.length} de ${profesoresDisponibles.length} docentes marcados`}
              </span>
              <button
                onClick={() => setMostrarModalImpresion(false)}
                className="px-4 py-2 bg-slate-200 hover:bg-slate-300 text-slate-800 text-xs font-bold rounded-xl transition-colors cursor-pointer"
              >
                Cerrar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal de Gestión de Versiones y Perfiles de Horario */}
      <ModalPerfilesHorario
        isOpen={mostrarModalPerfiles}
        onClose={() => setMostrarModalPerfiles(false)}
        apiBaseUrl={apiBaseUrl}
        onPerfilActivado={async () => {
          if (onRecargar) {
            await onRecargar();
          }
        }}
      />
    </div>
  );
};

export default HorarioGrid;
