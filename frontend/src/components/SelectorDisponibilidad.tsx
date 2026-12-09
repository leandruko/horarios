'use client';

import React, { useMemo, useState } from 'react';

interface SelectorDisponibilidadProps {
  value: string;
  onChange: (nuevoValor: string) => void;
  compacto?: boolean;
}

const DIAS = [
  { key: 'Lunes', corto: 'Lun' },
  { key: 'Martes', corto: 'Mar' },
  { key: 'Miércoles', corto: 'Mié' },
  { key: 'Jueves', corto: 'Jue' },
  { key: 'Viernes', corto: 'Vie' },
];

const BLOQUES_DIURNOS = [
  { key: 'Bloque 1', corto: 'B1', hora: '08:00' },
  { key: 'Bloque 2', corto: 'B2', hora: '08:45' },
  { key: 'Bloque 3', corto: 'B3', hora: '09:50' },
  { key: 'Bloque 4', corto: 'B4', hora: '10:35' },
  { key: 'Bloque 5', corto: 'B5', hora: '11:40' },
  { key: 'Bloque 6', corto: 'B6', hora: '12:25' },
  { key: 'Bloque 7', corto: 'B7', hora: '13:55' },
  { key: 'Bloque 8', corto: 'B8', hora: '14:40' },
  { key: 'Bloque 9', corto: 'B9', hora: '15:25' },
];

const BLOQUES_EPJA = [
  { key: 'Bloque 11 EPJA', corto: 'E1', hora: '17:00' },
  { key: 'Bloque 12 EPJA', corto: 'E2', hora: '18:40' },
  { key: 'Bloque 13 EPJA', corto: 'E3', hora: '20:20' },
];

function normalizarDia(d: string): string {
  const clean = d.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  if (clean.startsWith('lun')) return 'Lunes';
  if (clean.startsWith('mar')) return 'Martes';
  if (clean.startsWith('mie')) return 'Miércoles';
  if (clean.startsWith('jue')) return 'Jueves';
  if (clean.startsWith('vie')) return 'Viernes';
  return d.trim();
}

function normalizarBloque(b: string): string {
  const clean = b.trim();
  const sinHora = clean.split('(')[0].trim();
  return sinHora;
}

export const SelectorDisponibilidad: React.FC<SelectorDisponibilidadProps> = ({
  value,
  onChange,
  compacto = false,
}) => {
  const [mostrarEpja, setMostrarEpja] = useState<boolean>(false);

  const bloquesVisibles = useMemo(
    () => (mostrarEpja ? [...BLOQUES_DIURNOS, ...BLOQUES_EPJA] : BLOQUES_DIURNOS),
    [mostrarEpja]
  );

  // Parsear "Día|Bloque, Día|Bloque" a Set normalizado
  const { bloqueadosSet, otrosTokens } = useMemo(() => {
    const set = new Set<string>();
    const extras: string[] = [];
    const conocidos = new Set([
      ...BLOQUES_DIURNOS.map((b) => b.key),
      ...BLOQUES_EPJA.map((b) => b.key),
    ]);
    const diasConocidos = new Set(DIAS.map((d) => d.key));

    if (value && value.trim()) {
      for (const raw of value.split(',')) {
        const item = raw.trim();
        if (!item) continue;
        if (item.includes('|')) {
          const [dRaw, bRaw] = item.split('|', 2);
          const dNorm = normalizarDia(dRaw);
          const bNorm = normalizarBloque(bRaw);
          if (diasConocidos.has(dNorm) && conocidos.has(bNorm)) {
            set.add(`${dNorm}|${bNorm}`);
            continue;
          }
        }
        extras.push(item);
      }
    }
    return { bloqueadosSet: set, otrosTokens: extras };
  }, [value]);

  const emitirCambio = (nuevoSet: Set<string>) => {
    const ordenados: string[] = [];
    for (const d of DIAS) {
      for (const b of [...BLOQUES_DIURNOS, ...BLOQUES_EPJA]) {
        const token = `${d.key}|${b.key}`;
        if (nuevoSet.has(token)) {
          ordenados.push(token);
        }
      }
    }
    const finalTokens = [...ordenados, ...otrosTokens];
    onChange(finalTokens.join(', '));
  };

  const toggleCelda = (dia: string, bloque: string) => {
    const token = `${dia}|${bloque}`;
    const next = new Set(bloqueadosSet);
    if (next.has(token)) {
      next.delete(token);
    } else {
      next.add(token);
    }
    emitirCambio(next);
  };

  const toggleDiaCompleto = (dia: string) => {
    const bloquesDia = bloquesVisibles.filter((b) => !(dia === 'Viernes' && ['Bloque 7', 'Bloque 8', 'Bloque 9'].includes(b.key)));
    const todosMarcados = bloquesDia.every((b) => bloqueadosSet.has(`${dia}|${b.key}`));
    const next = new Set(bloqueadosSet);
    for (const b of bloquesDia) {
      const token = `${dia}|${b.key}`;
      if (todosMarcados) next.delete(token);
      else next.add(token);
    }
    emitirCambio(next);
  };

  const aplicarAtajo = (tipo: 'limpiar' | 'tardes' | 'primera_hora') => {
    const next = new Set(bloqueadosSet);
    if (tipo === 'limpiar') {
      next.clear();
      onChange('');
      return;
    }
    if (tipo === 'tardes') {
      for (const d of DIAS) {
        if (d.key === 'Viernes') continue;
        for (const bk of ['Bloque 7', 'Bloque 8', 'Bloque 9']) {
          next.add(`${d.key}|${bk}`);
        }
      }
    } else if (tipo === 'primera_hora') {
      for (const d of DIAS) {
        next.add(`${d.key}|Bloque 1`);
        next.add(`${d.key}|Bloque 2`);
      }
    }
    emitirCambio(next);
  };

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <span className="text-[11px] font-bold text-slate-700">
          Haz clic en los bloques donde el docente NO puede hacer clases:
        </span>
        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 border border-rose-200">
          {bloqueadosSet.size} bloque{bloqueadosSet.size === 1 ? '' : 's'} bloqueado{bloqueadosSet.size === 1 ? '' : 's'}
        </span>
      </div>

      {/* Atajos rápidos */}
      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={() => aplicarAtajo('primera_hora')}
          className="px-2 py-1 text-[10px] font-semibold rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer"
        >
          + Bloquear 1ra hora (B1-B2)
        </button>
        <button
          type="button"
          onClick={() => aplicarAtajo('tardes')}
          className="px-2 py-1 text-[10px] font-semibold rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer"
        >
          + Bloquear tardes (B7-B9)
        </button>
        <button
          type="button"
          onClick={() => setMostrarEpja((prev) => !prev)}
          className="px-2 py-1 text-[10px] font-semibold rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 cursor-pointer"
        >
          {mostrarEpja ? 'Ocultar EPJA' : '+ Ver bloques EPJA'}
        </button>
        {bloqueadosSet.size > 0 && (
          <button
            type="button"
            onClick={() => aplicarAtajo('limpiar')}
            className="px-2 py-1 text-[10px] font-bold rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 cursor-pointer ml-auto"
          >
            Limpiar
          </button>
        )}
      </div>

      {/* Grilla compacta clickeable */}
      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <table className="w-full text-center border-collapse">
          <thead>
            <tr className="bg-slate-50 border-b border-slate-200">
              <th className="py-1.5 px-1.5 text-[10px] font-bold text-slate-500 text-left">Blq</th>
              {DIAS.map((d) => (
                <th key={d.key} className="py-1.5 px-1">
                  <button
                    type="button"
                    onClick={() => toggleDiaCompleto(d.key)}
                    title={`Clic para bloquear o desbloquear todo el ${d.key}`}
                    className="text-[10px] font-extrabold text-slate-700 hover:text-indigo-700 cursor-pointer"
                  >
                    {d.corto}
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {bloquesVisibles.map((b) => (
              <tr key={b.key} className="hover:bg-slate-50/60">
                <td className="py-1 px-1.5 text-left whitespace-nowrap">
                  <span className="text-[10px] font-bold text-slate-700">{b.corto}</span>
                  {!compacto && (
                    <span className="text-[9px] text-slate-400 ml-1">{b.hora}</span>
                  )}
                </td>
                {DIAS.map((d) => {
                  const noAplica =
                    (d.key === 'Viernes' && ['Bloque 7', 'Bloque 8', 'Bloque 9'].includes(b.key)) ||
                    (d.key !== 'Lunes' && b.key === 'Bloque 13 EPJA');
                  if (noAplica) {
                    return (
                      <td key={d.key} className="p-0.5">
                        <div className="h-5 rounded bg-slate-100/70 text-[9px] text-slate-300 flex items-center justify-center select-none">
                          —
                        </div>
                      </td>
                    );
                  }
                  const bloqueado = bloqueadosSet.has(`${d.key}|${b.key}`);
                  return (
                    <td key={d.key} className="p-0.5">
                      <button
                        type="button"
                        onClick={() => toggleCelda(d.key, b.key)}
                        title={`${d.key} · ${b.key} (${b.hora}) — ${bloqueado ? 'BLOQUEADO (clic para liberar)' : 'Disponible (clic para bloquear)'}`}
                        className={`w-full h-5 rounded text-[10px] font-bold transition-all cursor-pointer ${
                          bloqueado
                            ? 'bg-rose-500 hover:bg-rose-600 text-white shadow-2xs'
                            : 'bg-emerald-50/70 hover:bg-rose-100 text-emerald-700 border border-emerald-200/70'
                        }`}
                      >
                        {bloqueado ? '✕' : '✓'}
                      </button>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex items-center justify-between text-[10px] text-slate-400">
        <span>✓ Verde = Disponible · ✕ Rojo = No disponible</span>
        <span>Clic en el día (Lun–Vie) marca el día completo</span>
      </div>
    </div>
  );
};

export default SelectorDisponibilidad;
