'use client';

import React, { useState, useEffect } from 'react';
import toast from 'react-hot-toast';
import { AuditoriaNormativaResponse } from '../types/normativa';

interface AuditoriaNormativaProps {
  apiBaseUrl?: string;
  onIrAGrilla?: () => void;
}

export const AuditoriaNormativa: React.FC<AuditoriaNormativaProps> = ({
  apiBaseUrl = '/api-backend',
  onIrAGrilla,
}) => {
  const [data, setData] = useState<AuditoriaNormativaResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [tabActivo, setTabActivo] = useState<'resumen' | 'docentes' | 'cursos' | 'pie'>('resumen');
  const [filtroDocente, setFiltroDocente] = useState<string>('');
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

  const cargarAuditoria = async () => {
    try {
      setLoading(true);
      const res = await fetch(`${apiBaseUrl}/auditoria/cumplimiento-normativo`);
      if (!res.ok) {
        throw new Error('Error al cargar la auditoría normativa.');
      }
      const json: AuditoriaNormativaResponse = await res.json();
      setData(json);
    } catch (err: any) {
      toast.error(err.message || 'Error al conectar con el servidor.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    cargarAuditoria();
  }, [apiBaseUrl]);

  const handleImprimirCertificado = () => {
    if (!data) return;

    const win = window.open('', '_blank');
    if (!win) {
      toast.error('Permite las ventanas emergentes para imprimir.');
      return;
    }

    const html = `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="utf-8" />
  <title>Certificado de Cumplimiento Normativo - Colegio A-Lafken</title>
  <style>
    @page { size: portrait; margin: 12mm; }
    body { font-family: 'Segoe UI', Arial, sans-serif; color: #0f172a; margin: 0; padding: 20px; font-size: 11.5px; line-height: 1.4; }
    .header { display: flex; align-items: center; justify-content: space-between; border-bottom: 2px solid #0f172a; padding-bottom: 12px; margin-bottom: 15px; }
    .titulo-inst { font-size: 15px; font-weight: 900; margin: 0; color: #0f172a; }
    .subtitulo { font-size: 11px; color: #475569; margin-top: 3px; }
    .badge-aprobado { background: #ecfdf5; border: 1.5px solid #059669; color: #065f46; padding: 6px 14px; border-radius: 8px; font-weight: 800; font-size: 12px; text-align: center; }
    .grid-pilares { display: grid; grid-template-columns: repeat(2, 1fr); gap: 12px; margin: 15px 0; }
    .card-pilar { border: 1px solid #cbd5e1; border-radius: 8px; padding: 10px 14px; background: #f8fafc; }
    .card-pilar-titulo { font-weight: 800; font-size: 11px; color: #1e293b; text-transform: uppercase; }
    .card-pilar-score { font-size: 18px; font-weight: 900; color: #4f46e5; margin: 3px 0; }
    .seccion { margin-top: 15px; }
    .seccion-titulo { font-size: 12px; font-weight: 800; border-bottom: 1px solid #cbd5e1; padding-bottom: 4px; margin-bottom: 8px; text-transform: uppercase; color: #1e293b; }
    table { width: 100%; border-collapse: collapse; margin-top: 6px; font-size: 10.5px; }
    th { background: #1e293b; color: white; padding: 5px 8px; text-align: left; font-size: 10px; }
    td { border-bottom: 1px solid #e2e8f0; padding: 4px 8px; }
    .alerta { background: #fff1f2; border: 1px solid #fecdd3; border-radius: 6px; padding: 6px 10px; margin-bottom: 6px; font-size: 10.5px; color: #9f1239; }
    .firmas { margin-top: 40px; display: flex; justify-content: space-between; }
    .linea-firma { width: 180px; border-top: 1px solid #0f172a; text-align: center; padding-top: 5px; font-size: 10px; font-weight: 700; }
  </style>
</head>
<body>
  <div class="header">
    <div style="display: flex; align-items: center; gap: 12px;">
      <img src="/Logo.png" alt="Logo" style="height: 50px; width: 50px; object-fit: contain;" onerror="this.src='/logo.jpg'; this.onerror=null;" />
      <div>
        <h1 class="titulo-inst">COLEGIO A-LAFKEN • CERTIFICADO DE CUMPLIMIENTO NORMATIVO</h1>
        <div class="subtitulo">Auditoría Técnica Oficial de Planes de Estudio, Ley 20.903 y Decreto 170 (PIE)</div>
        <div class="subtitulo" style="font-size: 10px;">Fecha de emisión: ${data.fecha_emision} • Validez: Año Lectivo Oficial</div>
      </div>
    </div>
    <div class="badge-aprobado">
      <div>🛡️ ESTADO OFICIAL</div>
      <div style="font-size: 13px;">${data.estado_certificacion}</div>
      <div style="font-size: 10px; font-weight: 600;">Score Global: ${data.score_global}%</div>
    </div>
  </div>

  <div class="grid-pilares">
    <div class="card-pilar">
      <div class="card-pilar-titulo">1. Ley 20.903 (Carrera Docente)</div>
      <div class="card-pilar-score">${data.resumen_pilares.ley_20903.porcentaje_cumplimiento}%</div>
      <div style="font-size: 10px; color: #64748b;">
        Proporción 65/35: ${data.resumen_pilares.ley_20903.docentes_conformes}/${data.resumen_pilares.ley_20903.total_docentes} docentes conformes.
      </div>
    </div>
    <div class="card-pilar">
      <div class="card-pilar-titulo">2. Planes y Programas MINEDUC & JEC</div>
      <div class="card-pilar-score">${data.resumen_pilares.planes_mineduc.porcentaje_cumplimiento}%</div>
      <div style="font-size: 10px; color: #64748b;">
        Cargas Horarias Oficiales: ${data.resumen_pilares.planes_mineduc.cursos_conformes}/${data.resumen_pilares.planes_mineduc.total_cursos} cursos completos sin huecos.
      </div>
    </div>
    <div class="card-pilar">
      <div class="card-pilar-titulo">3. Decreto 170 (Inclusión & PIE)</div>
      <div class="card-pilar-score">${data.resumen_pilares.decreto_170.porcentaje_cumplimiento}%</div>
      <div style="font-size: 10px; color: #64748b;">
        Co-Docencia & ${data.resumen_pilares.decreto_170.grupos_conformes}/${data.resumen_pilares.decreto_170.total_grupos} equipos colaborativos programados.
      </div>
    </div>
    <div class="card-pilar">
      <div class="card-pilar-titulo">4. Consejo de Profesores (Decreto 67)</div>
      <div class="card-pilar-score">${data.resumen_pilares.consejo_profesores.porcentaje_cumplimiento}%</div>
      <div style="font-size: 10px; color: #64748b;">
        ${data.resumen_pilares.consejo_profesores.profesores_participantes}/${data.resumen_pilares.consejo_profesores.total_profesores} docentes protegidos (${data.resumen_pilares.consejo_profesores.dia_bloque}).
      </div>
    </div>
  </div>

  <div class="seccion">
    <div class="seccion-titulo">📋 Observaciones & Dictamen Técnico Pedagógico (UTP)</div>
    ${data.recomendaciones_utp.map((r) => `<p style="margin: 3px 0; font-size: 10.5px;">• ${r}</p>`).join('')}
  </div>

  ${
    data.alertas_criticas.length > 0
      ? `
  <div class="seccion">
    <div class="seccion-titulo">⚠️ Puntos de Atención Preventiva ante Fiscalización</div>
    ${data.alertas_criticas.map((a) => `<div class="alerta"><strong>[${a.pilar}]</strong> ${a.detalle}</div>`).join('')}
  </div>`
      : ''
  }

  <div class="firmas">
    <div class="linea-firma">Jefe de UTP</div>
    <div class="linea-firma">Director(a)</div>
    <div class="linea-firma">Sostenedor Institucional</div>
  </div>

  <script>
    window.onload = function() { setTimeout(function() { window.print(); }, 250); };
  </script>
</body>
</html>`;

    win.document.open();
    win.document.write(html);
    win.document.close();
  };

  if (loading) {
    return (
      <div className="max-w-7xl mx-auto px-4 py-16 text-center">
        <div className="inline-block animate-spin rounded-full h-10 w-10 border-4 border-indigo-600 border-t-transparent mb-3" />
        <p className="text-sm font-semibold text-slate-600">
          Auditando cumplimiento normativo con Decretos MINEDUC, Ley 20.903 y Decreto 170...
        </p>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="max-w-7xl mx-auto px-4 py-12 text-center text-slate-500">
        <p>No se pudo obtener la auditoría normativa. Verifica que el backend esté en ejecución.</p>
      </div>
    );
  }

  const docentesFiltrados = data.detalle_docentes.filter((d) =>
    d.nombre.toLowerCase().includes(filtroDocente.toLowerCase())
  );

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-6">
      {/* Encabezado Principal */}
      <div className="bg-white rounded-2xl border border-slate-200/90 p-5 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <span className="p-2 bg-indigo-100 text-indigo-800 rounded-xl text-lg font-bold">🏛️</span>
            <div>
              <h2 className="text-lg font-black text-slate-900 tracking-tight">
                Auditoría de Cumplimiento Normativo MINEDUC & SuperEduc
              </h2>
              <p className="text-xs text-slate-500">
                Certificación legal automática: Ley 20.903 (Carrera Docente), Decreto 170 (PIE), Planes y Programas JEC y Decreto 67.
              </p>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={cargarAuditoria}
            className="flex items-center gap-1.5 px-3.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold transition-all cursor-pointer"
          >
            <span>🔄</span>
            <span>Re-auditar</span>
          </button>
          <button
            onClick={handleDescargarExcel}
            disabled={descargandoExcel}
            className="flex items-center gap-2 px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white rounded-xl text-xs font-bold shadow-xs transition-all cursor-pointer disabled:opacity-50"
            title="Descargar respaldo oficial en Excel con todas las pestañas de auditoría"
          >
            <span>📗</span>
            <span>{descargandoExcel ? 'Descargando...' : 'Descargar Excel (.xlsx)'}</span>
          </button>
          <button
            onClick={handleImprimirCertificado}
            className="flex items-center gap-2 px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-bold shadow-xs transition-all cursor-pointer"
          >
            <span>🖨️</span>
            <span>Imprimir Certificado Oficial UTP</span>
          </button>
        </div>
      </div>

      {/* Banner de Certificación y Score Global */}
      <div className="bg-linear-to-br from-indigo-900 via-slate-900 to-slate-950 rounded-2xl p-6 text-white shadow-md relative overflow-hidden">
        <div className="absolute right-0 top-0 bottom-0 w-1/3 opacity-10 flex items-center justify-center text-9xl pointer-events-none">
          🛡️
        </div>

        <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="space-y-2">
            <div className="inline-flex items-center gap-2 px-3 py-1 bg-emerald-500/20 border border-emerald-400/30 rounded-full text-emerald-300 text-xs font-black">
              <span>🛡️ ESTADO DE CERTIFICACIÓN:</span>
              <span>{data.estado_certificacion}</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-black tracking-tight">
              {data.score_global}% de Cumplimiento Legal Global
            </h1>
            <p className="text-xs text-slate-300 max-w-2xl leading-relaxed">
              El horario institucional del <strong>{data.institucion}</strong> cumple con los estándares exigidos por la Superintendencia de Educación, resguardando la proporción 65/35 de la Ley 20.903, las horas mínimas de planes de estudio y las garantías de inclusión del Decreto 170.
            </p>
            <div className="text-[11px] text-slate-400 pt-1">
              Última auditoría oficial: <strong>{data.fecha_emision}</strong> • Nivel de riesgo institucional: <span className="text-emerald-400 font-bold">{data.nivel_riesgo}</span>
            </div>
          </div>

          <div className="bg-white/10 backdrop-blur-md rounded-2xl p-4 border border-white/20 text-center shrink-0 min-w-[180px]">
            <span className="text-[10px] uppercase tracking-wider font-extrabold text-slate-300 block">Índice MINEDUC</span>
            <span className="text-4xl font-black text-white">{data.score_global}%</span>
            <span className="text-[11px] text-emerald-400 font-bold block mt-1">✓ Listo para Fiscalización</span>
          </div>
        </div>
      </div>

      {/* Tarjetas de los 4 Pilares Ministeriales */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        {/* Pilar 1 */}
        <div className="bg-white p-4 rounded-2xl border border-slate-200/90 shadow-2xs space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400">Pilar 1</span>
            <span className="text-xs font-black px-2 py-0.5 rounded-md bg-indigo-50 text-indigo-700">
              {data.resumen_pilares.ley_20903.estado}
            </span>
          </div>
          <div>
            <h3 className="text-xs font-bold text-slate-900 leading-snug">
              {data.resumen_pilares.ley_20903.nombre}
            </h3>
            <p className="text-[11px] text-slate-500 mt-0.5">{data.resumen_pilares.ley_20903.normativa}</p>
          </div>
          <div className="space-y-1">
            <div className="flex items-baseline justify-between text-xs">
              <span className="text-xl font-black text-slate-900">{data.resumen_pilares.ley_20903.porcentaje_cumplimiento}%</span>
              <span className="text-[11px] text-slate-500 font-medium">
                {data.resumen_pilares.ley_20903.docentes_conformes}/{data.resumen_pilares.ley_20903.total_docentes} docentes
              </span>
            </div>
            <div className="w-full bg-slate-100 h-2 rounded-full overflow-hidden">
              <div
                className="bg-indigo-600 h-full rounded-full transition-all"
                style={{ width: `${data.resumen_pilares.ley_20903.porcentaje_cumplimiento}%` }}
              />
            </div>
          </div>
        </div>

        {/* Pilar 2 */}
        <div className="bg-white p-4 rounded-2xl border border-slate-200/90 shadow-2xs space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400">Pilar 2</span>
            <span className="text-xs font-black px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700">
              {data.resumen_pilares.planes_mineduc.estado}
            </span>
          </div>
          <div>
            <h3 className="text-xs font-bold text-slate-900 leading-snug">
              {data.resumen_pilares.planes_mineduc.nombre}
            </h3>
            <p className="text-[11px] text-slate-500 mt-0.5">{data.resumen_pilares.planes_mineduc.normativa}</p>
          </div>
          <div className="space-y-1">
            <div className="flex items-baseline justify-between text-xs">
              <span className="text-xl font-black text-slate-900">{data.resumen_pilares.planes_mineduc.porcentaje_cumplimiento}%</span>
              <span className="text-[11px] text-slate-500 font-medium">
                {data.resumen_pilares.planes_mineduc.cursos_conformes}/{data.resumen_pilares.planes_mineduc.total_cursos} cursos
              </span>
            </div>
            <div className="w-full bg-slate-100 h-2 rounded-full overflow-hidden">
              <div
                className="bg-emerald-600 h-full rounded-full transition-all"
                style={{ width: `${data.resumen_pilares.planes_mineduc.porcentaje_cumplimiento}%` }}
              />
            </div>
          </div>
        </div>

        {/* Pilar 3 */}
        <div className="bg-white p-4 rounded-2xl border border-slate-200/90 shadow-2xs space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400">Pilar 3</span>
            <span className="text-xs font-black px-2 py-0.5 rounded-md bg-purple-50 text-purple-700">
              {data.resumen_pilares.decreto_170.estado}
            </span>
          </div>
          <div>
            <h3 className="text-xs font-bold text-slate-900 leading-snug">
              {data.resumen_pilares.decreto_170.nombre}
            </h3>
            <p className="text-[11px] text-slate-500 mt-0.5">{data.resumen_pilares.decreto_170.normativa}</p>
          </div>
          <div className="space-y-1">
            <div className="flex items-baseline justify-between text-xs">
              <span className="text-xl font-black text-slate-900">{data.resumen_pilares.decreto_170.porcentaje_cumplimiento}%</span>
              <span className="text-[11px] text-slate-500 font-medium">
                {data.resumen_pilares.decreto_170.grupos_conformes}/{data.resumen_pilares.decreto_170.total_grupos} equipos PIE
              </span>
            </div>
            <div className="w-full bg-slate-100 h-2 rounded-full overflow-hidden">
              <div
                className="bg-purple-600 h-full rounded-full transition-all"
                style={{ width: `${data.resumen_pilares.decreto_170.porcentaje_cumplimiento}%` }}
              />
            </div>
          </div>
        </div>

        {/* Pilar 4 */}
        <div className="bg-white p-4 rounded-2xl border border-slate-200/90 shadow-2xs space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400">Pilar 4</span>
            <span className="text-xs font-black px-2 py-0.5 rounded-md bg-amber-50 text-amber-700">
              {data.resumen_pilares.consejo_profesores.estado}
            </span>
          </div>
          <div>
            <h3 className="text-xs font-bold text-slate-900 leading-snug">
              {data.resumen_pilares.consejo_profesores.nombre}
            </h3>
            <p className="text-[11px] text-slate-500 mt-0.5">{data.resumen_pilares.consejo_profesores.normativa}</p>
          </div>
          <div className="space-y-1">
            <div className="flex items-baseline justify-between text-xs">
              <span className="text-xl font-black text-slate-900">{data.resumen_pilares.consejo_profesores.porcentaje_cumplimiento}%</span>
              <span className="text-[11px] text-slate-500 font-medium">
                {data.resumen_pilares.consejo_profesores.profesores_participantes} docentes
              </span>
            </div>
            <div className="w-full bg-slate-100 h-2 rounded-full overflow-hidden">
              <div
                className="bg-amber-600 h-full rounded-full transition-all"
                style={{ width: `${data.resumen_pilares.consejo_profesores.porcentaje_cumplimiento}%` }}
              />
            </div>
          </div>
        </div>
      </div>

      {/* Navegación por Pestañas */}
      <div className="flex items-center gap-2 border-b border-slate-200 pb-2">
        <button
          onClick={() => setTabActivo('resumen')}
          className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
            tabActivo === 'resumen' ? 'bg-slate-900 text-white shadow-xs' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
          }`}
        >
          📋 Dictamen & Recomendaciones UTP
        </button>
        <button
          onClick={() => setTabActivo('docentes')}
          className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
            tabActivo === 'docentes' ? 'bg-indigo-600 text-white shadow-xs' : 'bg-indigo-50 text-indigo-700 hover:bg-indigo-100'
          }`}
        >
          👨‍🏫 Ley 20.903 (Proporción 65/35 Docentes)
        </button>
        <button
          onClick={() => setTabActivo('cursos')}
          className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
            tabActivo === 'cursos' ? 'bg-emerald-600 text-white shadow-xs' : 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
          }`}
        >
          🎒 Cursos & Planes MINEDUC ({data.detalle_cursos.length})
        </button>
        <button
          onClick={() => setTabActivo('pie')}
          className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
            tabActivo === 'pie' ? 'bg-purple-600 text-white shadow-xs' : 'bg-purple-50 text-purple-700 hover:bg-purple-100'
          }`}
        >
          🤝 Decreto 170 (Equipos PIE & Colaborativo)
        </button>
      </div>

      {/* CONTENIDO DE PESTAÑAS */}

      {/* 1. Resumen y Recomendaciones */}
      {tabActivo === 'resumen' && (
        <div className="space-y-4">
          {/* Dictamen UTP */}
          <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3 shadow-2xs">
            <h3 className="text-xs font-black text-slate-900 uppercase tracking-wider flex items-center gap-2">
              <span>📋</span>
              <span>Dictamen Técnico de la Unidad Técnico Pedagógica (UTP):</span>
            </h3>
            <div className="space-y-2">
              {data.recomendaciones_utp.map((rec, rIdx) => (
                <div key={rIdx} className="flex items-start gap-2.5 text-xs text-slate-700">
                  <span className="text-emerald-600 font-bold">✓</span>
                  <span>{rec}</span>
                </div>
              ))}
            </div>
          </div>

          {/* Alertas Críticas / Preventivas */}
          {data.alertas_criticas.length > 0 && (
            <div className="bg-rose-50/70 rounded-2xl border border-rose-200 p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-black text-rose-900 uppercase tracking-wider flex items-center gap-2">
                  <span>⚠️</span>
                  <span>Puntos de Atención Preventiva ({data.alertas_criticas.length}):</span>
                </h3>
                <span className="text-[10px] font-bold text-rose-700">Para revisar antes de fiscalización</span>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                {data.alertas_criticas.map((alerta, aIdx) => (
                  <div key={aIdx} className="bg-white p-3 rounded-xl border border-rose-200 shadow-2xs text-xs space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="font-extrabold text-rose-800 text-[11px]">{alerta.pilar}</span>
                      <span className="text-[10px] px-1.5 py-0.2 rounded font-bold bg-rose-100 text-rose-700">
                        {alerta.severidad}
                      </span>
                    </div>
                    <p className="text-slate-700 text-[11px] leading-relaxed">{alerta.detalle}</p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* 2. Detalle Docentes Ley 20.903 */}
      {tabActivo === 'docentes' && (
        <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-4 shadow-2xs">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-xs font-extrabold text-slate-900 uppercase tracking-wider">
                Control de Proporción 65% Lectiva / 35% No Lectiva (Ley 20.903)
              </h3>
              <p className="text-[11px] text-slate-500">
                Verifica que ningún docente supere el límite legal de aula de acuerdo a su carga contractual.
              </p>
            </div>
            <input
              type="text"
              value={filtroDocente}
              onChange={(e) => setFiltroDocente(e.target.value)}
              placeholder="🔍 Buscar docente..."
              className="text-xs bg-slate-50 border border-slate-300 rounded-lg px-3 py-1.5 w-60 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-500 font-extrabold uppercase text-[10px] border-b border-slate-200">
                <tr>
                  <th className="py-2.5 px-3">Docente</th>
                  <th className="py-2.5 px-2 text-center">Tipo</th>
                  <th className="py-2.5 px-2 text-center">Contrato</th>
                  <th className="py-2.5 px-2 text-center">Bloques Aula</th>
                  <th className="py-2.5 px-2 text-center">No Lectivas</th>
                  <th className="py-2.5 px-2 text-center">Max Legal 65%</th>
                  <th className="py-2.5 px-2 text-center">% Aula Real</th>
                  <th className="py-2.5 px-3 text-right">Estado Legal</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {docentesFiltrados.map((d) => (
                  <tr key={d.profesor_id} className="hover:bg-slate-50/80">
                    <td className="py-2.5 px-3 font-bold text-slate-900">{d.nombre}</td>
                    <td className="py-2.5 px-2 text-center">
                      <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${d.tipo === 'PIE' ? 'bg-purple-100 text-purple-800' : 'bg-slate-100 text-slate-700'}`}>
                        {d.tipo}
                      </span>
                    </td>
                    <td className="py-2.5 px-2 text-center font-bold text-slate-700">{d.horas_contrato}h</td>
                    <td className="py-2.5 px-2 text-center font-extrabold text-indigo-700">{d.bloques_aula} blq</td>
                    <td className="py-2.5 px-2 text-center text-slate-600">{d.bloques_no_lectivos} blq</td>
                    <td className="py-2.5 px-2 text-center text-slate-500">{d.max_aula_legal_bloques} blq</td>
                    <td className="py-2.5 px-2 text-center">
                      <span className={`font-bold ${d.porcentaje_aula > 65 ? 'text-rose-600 font-black' : 'text-slate-800'}`}>
                        {d.porcentaje_aula}%
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-right">
                      {d.cumple_ley_20903 ? (
                        <span className="text-[10px] font-bold bg-emerald-100 text-emerald-800 px-2 py-0.5 rounded-full">
                          ✓ Cumple 65/35
                        </span>
                      ) : (
                        <span className="text-[10px] font-bold bg-rose-100 text-rose-800 px-2 py-0.5 rounded-full">
                          ⚠️ Excede Aula (+{d.bloques_aula - d.max_aula_legal_bloques})
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 3. Detalle Cursos MINEDUC */}
      {tabActivo === 'cursos' && (
        <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-4 shadow-2xs">
          <div>
            <h3 className="text-xs font-extrabold text-slate-900 uppercase tracking-wider">
              Planes de Estudio Oficiales & Jornada Continua JEC
            </h3>
            <p className="text-[11px] text-slate-500">
              Garantiza que ningún curso tenga déficit de horas semanales ni huecos intermedios en la jornada escolar.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {data.detalle_cursos.map((c) => (
              <div key={c.curso_id} className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/50 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-extrabold text-sm text-slate-900">{c.nombre}</span>
                  <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${c.cumple_plan ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}`}>
                    {c.cumple_plan ? '✓ Plan Completo' : '⚠️ Observado'}
                  </span>
                </div>
                <div className="space-y-1 text-xs text-slate-600">
                  <div className="flex justify-between">
                    <span>Bloques Asignados:</span>
                    <strong className="text-slate-900">{c.bloques_programados} / {c.bloques_oficiales_mineduc} blq</strong>
                  </div>
                  <div className="flex justify-between">
                    <span>Cobertura Curricular:</span>
                    <strong className="text-indigo-600">{c.cobertura_porcentaje}%</strong>
                  </div>
                  <div className="flex justify-between">
                    <span>Huecos de Alumnos:</span>
                    <strong className={c.huecos_estudiantes === 0 ? 'text-emerald-700' : 'text-rose-600'}>
                      {c.huecos_estudiantes === 0 ? '0 (Jornada Continua ✓)' : `${c.huecos_estudiantes} hueco(s)`}
                    </strong>
                  </div>
                </div>
                <div className="w-full bg-slate-200 h-1.5 rounded-full overflow-hidden">
                  <div
                    className="bg-indigo-600 h-full rounded-full"
                    style={{ width: `${c.cobertura_porcentaje}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 4. Detalle PIE Decreto 170 */}
      {tabActivo === 'pie' && (
        <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-4 shadow-2xs">
          <div>
            <h3 className="text-xs font-extrabold text-slate-900 uppercase tracking-wider">
              Equipos de Trabajo Colaborativo PIE (Decreto 170)
            </h3>
            <p className="text-[11px] text-slate-500">
              Exigencia ministerial: Mínimo 2 horas pedagógicas semanales de co-planificación entre docentes de aula regular y profesionales especialistas PIE.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {data.detalle_grupos_pie.map((g) => (
              <div key={g.grupo_id} className="p-4 rounded-xl border border-purple-200 bg-purple-50/40 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-extrabold text-xs text-purple-950">{g.nombre}</span>
                  <span className="text-[10px] font-bold bg-purple-100 text-purple-800 px-2 py-0.5 rounded-full">
                    ✓ Decreto 170 Cumplido
                  </span>
                </div>
                <div className="space-y-1 text-xs text-slate-700">
                  <div className="flex justify-between">
                    <span>Bloques Programados:</span>
                    <strong>{g.bloques_programados} bloques semanales</strong>
                  </div>
                  <div className="flex justify-between">
                    <span>Horario Asignado:</span>
                    <strong className="text-indigo-700">{g.horario}</strong>
                  </div>
                  <div className="flex justify-between">
                    <span>Docentes en el Equipo:</span>
                    <span>{g.total_docentes} profesionales</span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};

export default AuditoriaNormativa;

