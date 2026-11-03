# Sistema de Generación de Horarios Escolares con Co-Docencia PIE (MVP)

MVP de **School Timetabling** diseñado para colegios con niveles de **Básica, Media y EPJA (Educación de Jóvenes y Adultos)**. Resuelve automáticamente la asignación de bloques horarios eliminando topes y garantizando la presencia simultánea de profesores regulares y educadores del **Programa de Integración Escolar (PIE)** en co-docencia (*co-teaching*).

---

## 🛠️ Stack Tecnológico

- **Frontend:** Next.js (App Router), React 18, Tailwind CSS, TypeScript.
- **Backend:** FastAPI (Python 3.9+), Pydantic v2.
- **Base de Datos:** SQLite con SQLAlchemy ORM.
- **Motor Matemático (OR):** Google OR-Tools (`cp_model.CpModel` - Constraint Programming SAT Solver).

---

## 📐 Modelo de Optimización (Google OR-Tools)

### Variables de Decisión
$$X_{c, d, b} \in \{0, 1\}$$
Donde $X_{c, d, b} = 1$ si la carga académica $c$ es impartida en el día $d$ y bloque horario $b$.

### Restricciones Duras (Hard Constraints)

1. **Cumplimiento de Bloques Requeridos (Hard 4):**
   Cada carga académica $c$ debe recibir exactamente la cantidad de bloques semanales exigidos por plan de estudio:
   $$\sum_{d \in D} \sum_{b \in B} X_{c, d, b} = \text{bloques\_requeridos}_c \quad \forall c \in C$$

2. **Sin Topes de Curso (Hard 2):**
   Un curso $k$ no puede tener más de una asignatura en el mismo día y bloque:
   $$\sum_{c \in C : c.\text{curso\_id} = k} X_{c, d, b} \le 1 \quad \forall k \in \text{Cursos}, \forall (d, b) \in D \times B$$

3. **Sin Topes Docentes y Co-Docencia Sincronizada (Hard 1 y 3):**
   - Una `CargaAcademica` que requiere PIE (`requiere_pie = True`) tiene asignados simultáneamente al `profesor_regular_id` y al `profesor_pie_id`.
   - Cuando $X_{c, d, b} = 1$, ambos docentes son ubicados obligatoriamente en la misma aula y bloque.
   - Para cualquier docente $p$ (sea Regular o PIE), este solo puede estar en **a lo sumo una clase** por ranura temporal:
   $$\sum_{c \in C : c.\text{prof\_reg} = p \lor (c.\text{req\_pie} \land c.\text{prof\_pie} = p)} X_{c, d, b} \le 1 \quad \forall p \in \text{Profesores}, \forall (d, b) \in D \times B$$

---

## 🚀 Puesta en Marcha Local

### 1. Backend (FastAPI + OR-Tools)

```bash
cd backend

# Instalar dependencias
pip install -r requirements.txt

# (Opcional) Ejecutar verificación y pruebas del solver en consola:
python test_solver.py

# Iniciar el servidor API en http://localhost:8000
uvicorn main:app --reload --port 8000
```

- Documentación interactiva Swagger: [http://localhost:8000/docs](http://localhost:8000/docs)
- Endpoint para sembrar datos demo: `POST http://localhost:8000/seed-demo-data`
- Endpoint para resolver horarios: `POST http://localhost:8000/generar-horario`

### 2. Frontend (Next.js + Tailwind CSS)

```bash
cd frontend

# Instalar dependencias
npm install

# Iniciar servidor de desarrollo en http://localhost:3000
npm run dev
```

Visita [http://localhost:3000](http://localhost:3000) en tu navegador.

---

## 📊 Componentes y Estructura del Proyecto

```
horarios/
├── backend/
│   ├── database.py             # Motor SQLAlchemy y sesión SQLite
│   ├── models.py               # Modelos Profesor, Curso, CargaAcademica, HorarioGenerado
│   ├── schemas.py              # Esquemas Pydantic v2
│   ├── services/
│   │   └── solver.py           # Motor CP-SAT de Google OR-Tools
│   ├── main.py                 # Endpoints FastAPI y controlador de seed
│   ├── test_solver.py          # Script de validación local
│   └── requirements.txt
├── frontend/
│   ├── src/
│   │   ├── app/
│   │   │   ├── layout.tsx
│   │   │   ├── page.tsx        # Integración de fetch, carga demo y solver
│   │   │   └── globals.css
│   │   ├── components/
│   │   │   └── HorarioGrid.tsx # Grilla interactiva matricial con filtros y co-docencia
│   │   └── types/
│   │       └── horario.ts      # Interfaces TypeScript
│   ├── package.json
│   ├── tailwind.config.js
│   └── tsconfig.json
└── README.md
```
