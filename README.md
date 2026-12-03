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

## 🚀 Puesta en Marcha Rápida para Revisión (1 Clic desde GitHub ZIP)

Cualquier usuario puede descargar este repositorio como ZIP desde GitHub (**Code -> Download ZIP**), descomprimirlo y probar el sistema **sin necesidad de instalar Node.js ni ejecutar comandos manuales**.

### Opción 1: Ejecutar desde el ZIP de GitHub (Recomendada)
1. Descarga el proyecto (botón verde **Code -> Download ZIP**) y descomprime la carpeta.
2. Haz doble clic en **`EJECUTAR_HORARIOS.bat`**.
3. **¿Qué ocurre automáticamente?**
   - Si falta Python en el computador, el script intenta instalarlo con `winget` o abre el enlace oficial de descarga.
   - La primera vez crea el entorno virtual `.venv` e instala las librerías de Python automáticamente (~1 minuto). **No necesita Node.js** porque la interfaz web ya viene precompilada en `backend/static/`.
   - Inicia el sistema y abre automáticamente tu navegador en `http://127.0.0.1:8000` (o un puerto libre cercano) con toda la base de datos lista.
   - Al terminar, simplemente cierra la ventana de la consola o presiona `Ctrl + C`.

### Opción 2: Generar Ejecutable `.exe` Portable (Cero instalaciones en el PC destino)
Si deseas entregar el sistema a un usuario que **no tiene ni Python ni Node.js**:
1. En tu PC de desarrollo, haz doble clic en **`compilar_exe.bat`**.
2. Esto generará la carpeta portable **`dist_exe/Horarios_ALafken/`** con el ejecutable **`Horarios_ALafken.exe`** y su base de datos `horarios.db`.
3. Comprime la carpeta `dist_exe/Horarios_ALafken` en un `.zip` y compártela (pendrive, Drive, correo). El usuario solo descomprime y hace doble clic en `Horarios_ALafken.exe`.

### Scripts Incluidos
- `EJECUTAR_HORARIOS.bat`: Único archivo necesario para instalar (la 1ra vez) y ejecutar el sistema en 1 clic (sin Node.js).
- `compilar_exe.bat`: Empaqueta la aplicación completa en `dist_exe/Horarios_ALafken/Horarios_ALafken.exe`.
- `actualizar_interfaz.bat`: Recompila `frontend/` y actualiza `backend/static/` tras editar la interfaz React/Next.js.
- `iniciar_desarrollo.bat`: Levanta Backend (`8000`) y Frontend con Hot Reload (`3000`) para programar cambios.

---

## 🛠️ Puesta en Marcha Manual (Desarrollo)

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
