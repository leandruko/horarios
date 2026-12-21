"""
models.py
Definición de las entidades del modelo relacional usando SQLAlchemy ORM.
Soporta:
1. Desglose Contractual Docente (Horas de Aula, Ley 20.903, Coordinación, Apoderados, Trabajo Pedagógico).
2. Grupos de Trabajo Colaborativo Multi-Docente (Decreto 170).
3. Bandas de Electivos Simultáneos para 3° y 4° Medio.
4. Jornada Extendida y Vespertina para EPJA.
5. Co-Docencia Parcial y Aula de Recursos (AR).
"""

from datetime import datetime
from sqlalchemy import Column, Integer, String, Boolean, ForeignKey, Table, DateTime, Text, Float
from sqlalchemy.orm import relationship
from database import Base

# Tabla intermedia: Profesores en Grupos de Trabajo Colaborativo
grupo_colaborativo_profesores = Table(
    "grupo_colaborativo_profesores",
    Base.metadata,
    Column("grupo_id", Integer, ForeignKey("grupos_colaborativos.id", ondelete="CASCADE"), primary_key=True),
    Column("profesor_id", Integer, ForeignKey("profesores.id", ondelete="CASCADE"), primary_key=True),
)

# Tabla intermedia: Cursos que participan en una Banda Electiva (ej: 3° y 4° Medio)
banda_electiva_cursos = Table(
    "banda_electiva_cursos",
    Base.metadata,
    Column("banda_id", Integer, ForeignKey("bandas_electivas.id", ondelete="CASCADE"), primary_key=True),
    Column("curso_id", Integer, ForeignKey("cursos.id", ondelete="CASCADE"), primary_key=True),
)


class Profesor(Base):
    __tablename__ = "profesores"

    id = Column(Integer, primary_key=True, index=True)
    nombre = Column(String(100), nullable=False)
    tipo = Column(String(20), nullable=False)  # 'Regular' o 'PIE'
    horas_contrato = Column(Integer, nullable=False, default=30)  # Total horas de contrato

    # Desglose contractual en bloques para el solver (45 min c/u)
    horas_ley_20903 = Column(Integer, nullable=False, default=4)          # Bloques no lectivos Ley 20.903
    horas_coordinacion = Column(Integer, nullable=False, default=2)       # Bloques reunión de coordinación
    horas_atencion_apoderados = Column(Integer, nullable=False, default=1) # Bloques reunión PIE / apoderados
    horas_trabajo_pedagogico = Column(Integer, nullable=False, default=2)  # Bloques trabajo pedagógico en horario

    # Desglose de Carga Horaria exacto en MINUTOS cronológicos (Horas y Minutos reales, ej: 1h 05m, 2h 35m, 5h 30m, 2h 50m)
    minutos_lectivos_manual = Column(Integer, nullable=True, default=None)    # Si es None, se calcula de bloques_aula * 45m
    minutos_ley_20903 = Column(Integer, nullable=False, default=240)          # Ej: 4h 00m = 240 min
    minutos_coordinacion = Column(Integer, nullable=False, default=120)       # Ej: 2h 00m = 120 min
    minutos_reunion_pie = Column(Integer, nullable=False, default=65)         # Ej: 1h 05m = 65 min (Reunión PIE / Apoderados)
    minutos_trabajo_pedagogico = Column(Integer, nullable=False, default=155) # Ej: 2h 35m = 155 min
    minutos_colaborativo_pie = Column(Integer, nullable=False, default=0)     # Ej: 5h 30m = 330 min (si 0, usa grupos * 45m)
    minutos_recreo = Column(Integer, nullable=False, default=170)             # Ej: 2h 50m = 170 min

    # Disponibilidad horaria y jornada del profesor
    jornada_laboral = Column(String(30), nullable=False, default="COMPLETA")  # 'COMPLETA', 'MAÑANA', 'TARDE', 'VESPERTINA'
    bloques_no_disponibles = Column(String(500), nullable=True)  # Formato: "Dia|Bloque,Dia|Bloque" (ej: "Viernes|Bloque 8,Miércoles|Bloque 9")
    beneficio_epja_ingreso_tardio = Column(Boolean, nullable=False, default=False)  # Beneficio para docentes EPJA: evita clases a primera hora (08:00 - 09:30) y ubica electivos/talleres en la tarde
    asiste_consejo_profesores = Column(Boolean, nullable=False, default=True)  # Si debe asistir al Consejo de Profesores (Martes 16:30 - 18:30)

    # Relaciones
    cargas_regulares = relationship(
        "CargaAcademica",
        foreign_keys="CargaAcademica.profesor_regular_id",
        back_populates="profesor_regular"
    )
    cargas_pie = relationship(
        "CargaAcademica",
        foreign_keys="CargaAcademica.profesor_pie_id",
        back_populates="profesor_pie"
    )
    grupos_colaborativos = relationship(
        "GrupoColaborativo",
        secondary=grupo_colaborativo_profesores,
        back_populates="profesores"
    )

    def __repr__(self):
        return f"<Profesor(id={self.id}, nombre='{self.nombre}', tipo='{self.tipo}', contrato={self.horas_contrato}h, jornada='{self.jornada_laboral}')>"


class Curso(Base):
    __tablename__ = "cursos"

    id = Column(Integer, primary_key=True, index=True)
    nombre = Column(String(80), nullable=False)   # Ej: "Pre-Kínder A", "Kínder A", "7° Básico A", "3° Medio B", "EPJA Nivel 1"
    nivel = Column(String(30), nullable=False)    # 'Parvularia', 'Basica', 'Media', 'EPJA'
    jornada = Column(String(30), nullable=False, default="COMPLETA")  # 'MAÑANA', 'TARDE', 'COMPLETA', 'VESPERTINA'
    sala = Column(String(100), nullable=True)     # Ej: "Sala 1° Básico", "Sala 3° Medio"

    cargas = relationship("CargaAcademica", back_populates="curso", cascade="all, delete-orphan")
    bandas_electivas = relationship(
        "BandaElectiva",
        secondary=banda_electiva_cursos,
        back_populates="cursos"
    )

    def __repr__(self):
        return f"<Curso(id={self.id}, nombre='{self.nombre}', nivel='{self.nivel}', jornada='{self.jornada}')>"


class Materia(Base):
    __tablename__ = "materias"

    id = Column(Integer, primary_key=True, index=True)
    nombre = Column(String(100), nullable=False, unique=True)
    area = Column(String(50), nullable=True, default="General")

    def __repr__(self):
        return f"<Materia(id={self.id}, nombre='{self.nombre}', area='{self.area}')>"


class CargaAcademica(Base):
    __tablename__ = "cargas_academicas"

    id = Column(Integer, primary_key=True, index=True)
    profesor_regular_id = Column(Integer, ForeignKey("profesores.id"), nullable=False)
    profesor_pie_id = Column(Integer, ForeignKey("profesores.id"), nullable=True)
    curso_id = Column(Integer, ForeignKey("cursos.id"), nullable=False)
    asignatura = Column(String(100), nullable=False)
    sala = Column(String(100), nullable=True)     # Espacio específico (ej: "Gimnasio", "Lab. Ciencias") si difiere de la sala del curso

    # Desglose de horas pedagógicas
    bloques_totales = Column(Integer, nullable=False, default=4)
    bloques_co_docencia = Column(Integer, nullable=False, default=0)
    bloques_aula_recursos = Column(Integer, nullable=False, default=0)
    horas_colaborativo = Column(Integer, nullable=False, default=0)
    requiere_pie = Column(Boolean, default=False, nullable=False)

    profesor_regular = relationship("Profesor", foreign_keys=[profesor_regular_id], back_populates="cargas_regulares")
    profesor_pie = relationship("Profesor", foreign_keys=[profesor_pie_id], back_populates="cargas_pie")
    curso = relationship("Curso", back_populates="cargas")
    horarios = relationship("HorarioGenerado", back_populates="carga_academica", cascade="all, delete-orphan")

    @property
    def bloques_requeridos(self):
        return self.bloques_totales


class GrupoColaborativo(Base):
    """
    Grupo de trabajo colaborativo (Decreto 170 / Departamentos / Ciclos).
    Todos los profesores miembros deben coincidir en el mismo bloque sin alumnos.
    """
    __tablename__ = "grupos_colaborativos"

    id = Column(Integer, primary_key=True, index=True)
    nombre = Column(String(100), nullable=False)  # Ej: "Colaborativo 3° y 4° Medio", "Colaborativo Lenguaje Básica"
    bloques_semanales = Column(Integer, nullable=False, default=2)
    sala = Column(String(100), nullable=True, default="Sala de Profesores")  # Ej: "Sala de Profesores", "Sala de Reuniones UTP", "Biblioteca CRA"

    profesores = relationship(
        "Profesor",
        secondary=grupo_colaborativo_profesores,
        back_populates="grupos_colaborativos"
    )


class BandaElectiva(Base):
    """
    Banda de asignaturas electivas simultáneas (Plan Diferenciado 3° y 4° Medio).
    Todos los electivos ocurren en el mismo bloque, bloqueando a los cursos participantes.
    """
    __tablename__ = "bandas_electivas"

    id = Column(Integer, primary_key=True, index=True)
    nombre = Column(String(100), nullable=False)  # Ej: "Banda Electiva 1 (3° y 4° Medio)"
    bloques_semanales = Column(Integer, nullable=False, default=6)
    bloques_por_dia = Column(Integer, nullable=False, default=2)  # 2 = sesiones de 2 bloques (ej. 3 días), 3 = sesiones de 3 bloques seguidos (ej. 2 días 13:55-16:10)
    preferencia_horario = Column(String(30), nullable=False, default="PRIMERA_HORA")  # 'PRIMERA_HORA', 'ULTIMA_HORA', 'LIBRE'

    cursos = relationship(
        "Curso",
        secondary=banda_electiva_cursos,
        back_populates="bandas_electivas"
    )
    items = relationship("BandaElectivaItem", back_populates="banda", cascade="all, delete-orphan")


class BandaElectivaItem(Base):
    """
    Cada asignatura electiva individual dentro de la banda con su profesor asignado.
    """
    __tablename__ = "banda_electiva_items"

    id = Column(Integer, primary_key=True, index=True)
    banda_id = Column(Integer, ForeignKey("bandas_electivas.id", ondelete="CASCADE"), nullable=False)
    profesor_id = Column(Integer, ForeignKey("profesores.id"), nullable=False)
    asignatura = Column(String(100), nullable=False)  # Ej: "Biología Celular", "Taller de Literatura", "Límites y Derivadas"
    sala = Column(String(100), nullable=True)          # Ej: "Laboratorio de Ciencias", "Taller de Artes", "Lab. Computación"

    banda = relationship("BandaElectiva", back_populates="items")
    profesor = relationship("Profesor")


class HorarioGenerado(Base):
    """
    Resultado global generado por Google OR-Tools CP-SAT.
    """
    __tablename__ = "horarios_generados"

    id = Column(Integer, primary_key=True, index=True)
    carga_academica_id = Column(Integer, ForeignKey("cargas_academicas.id"), nullable=True)
    profesor_id = Column(Integer, ForeignKey("profesores.id"), nullable=True)
    profesor_pie_id = Column(Integer, ForeignKey("profesores.id"), nullable=True)
    curso_id = Column(Integer, ForeignKey("cursos.id"), nullable=True)
    banda_electiva_id = Column(Integer, ForeignKey("bandas_electivas.id"), nullable=True)
    grupo_colaborativo_id = Column(Integer, ForeignKey("grupos_colaborativos.id"), nullable=True)

    dia = Column(String(20), nullable=False)
    bloque = Column(String(50), nullable=False)
    posicion_anterior_dia = Column(String(20), nullable=True)
    posicion_anterior_bloque = Column(String(50), nullable=True)

    tipo_actividad = Column(
        String(40),
        nullable=False,
        default="CLASE_REGULAR"
    )  # 'CLASE_REGULAR', 'CO_DOCENCIA', 'AULA_RECURSOS', 'ELECTIVO', 'TRABAJO_COLABORATIVO', 'LEY_20903', 'REUNION_COORDINACION', 'ATENCION_APODERADOS', 'TRABAJO_PEDAGOGICO'

    titulo = Column(String(150), nullable=False)
    sala = Column(String(100), nullable=True)  # Espacio / Sala asignada (ej: "Lab. Ciencias", "Sala de Profesores", "Sala 3° Medio")
    bloque_fijo = Column(Boolean, default=False)  # Candado: el solver respeta esta posición al regenerar

    carga_academica = relationship("CargaAcademica", back_populates="horarios")
    profesor = relationship("Profesor", foreign_keys=[profesor_id])
    profesor_pie = relationship("Profesor", foreign_keys=[profesor_pie_id])
    curso = relationship("Curso", foreign_keys=[curso_id])
    banda_electiva = relationship("BandaElectiva")
    grupo_colaborativo = relationship("GrupoColaborativo")


class PerfilHorario(Base):
    """
    Versión / Snapshot de Horario guardada para rotación y comparación de escenarios.
    Permite restaurar cualquier horario anterior con 1 clic.
    """
    __tablename__ = "perfiles_horario"

    id = Column(Integer, primary_key=True, index=True)
    codigo_version = Column(String(24), nullable=True, default="v1.0")
    nombre = Column(String(120), nullable=False)
    descripcion = Column(String(300), nullable=True)
    estado = Column(String(30), nullable=True, default="BORRADOR")  # BORRADOR, EN_REVISION, OFICIAL, AUTO_RESPALDO, ARCHIVADA
    notas_cambio = Column(Text, nullable=True)
    es_automatico = Column(Boolean, default=False)
    origen_version = Column(String(150), nullable=True)
    fecha_creacion = Column(DateTime, default=datetime.utcnow)
    es_activo = Column(Boolean, default=False)
    total_bloques = Column(Integer, default=0)
    total_ventanas = Column(Integer, default=0)
    score_confort = Column(Float, default=100.0)
    score_normativa = Column(Float, default=100.0)
    datos_json = Column(Text, nullable=False)


class SalaCompartida(Base):
    """
    Espacios físicos compartidos del colegio (Gimnasio, Laboratorios, Enlaces, Música, Artes, CRA).
    El motor evita asignar más clases simultáneas que `capacidad_simultanea` en el mismo bloque.
    """
    __tablename__ = "salas_compartidas"

    id = Column(Integer, primary_key=True, index=True)
    nombre = Column(String(120), nullable=False, unique=True)
    capacidad_simultanea = Column(Integer, nullable=False, default=1)
    activa = Column(Boolean, default=True)


class SyncEstado(Base):
    """
    Registro de revisión global y candado de generación para sincronización en vivo
    entre múltiples PCs conectados a la misma base de datos PostgreSQL en Supabase.
    """
    __tablename__ = "sync_estado"

    id = Column(Integer, primary_key=True)
    revision = Column(Integer, nullable=False, default=1)
    ultimo_cambio_en = Column(DateTime, default=datetime.utcnow)
    ultimo_autor = Column(String(80), nullable=True, default="Sistema")
    ultimo_resumen = Column(String(200), nullable=True, default="Estado inicial")
    generando_activo = Column(Boolean, nullable=False, default=False)
    generando_por = Column(String(100), nullable=True)
    generando_desde = Column(DateTime, nullable=True)
