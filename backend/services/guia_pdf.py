"""
services/guia_pdf.py
Genera una Guía Rápida de Uso (PDF A4 de 2 páginas) con todas las funciones clave
para crear, editar, versionar y compartir horarios escolares.
"""

from datetime import datetime
from fpdf import FPDF
from services.pdf_exporter import _limpiar_texto_pdf, _buscar_logo, dibujar_marca_agua_pdf


def generar_guia_rapida_pdf() -> bytes:
    pdf = FPDF(orientation="P", unit="mm", format="A4")
    pdf.set_auto_page_break(auto=True, margin=14)
    logo_path = _buscar_logo()
    fecha = datetime.now().strftime("%d/%m/%Y")

    def dibujar_titulo_seccion(num: str, titulo: str):
        pdf.ln(2)
        pdf.set_fill_color(238, 242, 255)
        pdf.set_draw_color(199, 210, 254)
        pdf.set_text_color(30, 27, 75)
        pdf.set_font("Helvetica", "B", 10.5)
        pdf.cell(0, 7.5, _limpiar_texto_pdf(f"  {num}  {titulo}"), border=1, ln=True, fill=True)
        pdf.ln(1.5)
        pdf.set_text_color(30, 41, 59)

    def dibujar_item(negrita: str, texto: str):
        pdf.set_font("Helvetica", "B", 9)
        pdf.set_text_color(15, 23, 42)
        pdf.cell(5, 5, "-", ln=False)
        pdf.multi_cell(0, 4.8, _limpiar_texto_pdf(f"{negrita}: {texto}"))
        pdf.ln(0.6)

    # --- PÁGINA 1: FLUJO PARA CREAR UN HORARIO ---
    pdf.add_page()
    pdf.set_fill_color(15, 23, 42)
    pdf.rect(10, 10, 190, 20, "F")
    x_txt = 14
    if logo_path:
        try:
            pdf.set_fill_color(255, 255, 255)
            pdf.rect(12.2, 11.8, 15.5, 16.4, "F")
            pdf.image(logo_path, x=13.4, y=12.6, h=14.8)
            x_txt = 31
        except Exception:
            pass
    pdf.set_xy(x_txt, 13)
    pdf.set_text_color(255, 255, 255)
    pdf.set_font("Helvetica", "B", 14)
    pdf.cell(145, 7, _limpiar_texto_pdf("GUIA RAPIDA DE USO - SISTEMA DE HORARIOS"))
    pdf.set_xy(x_txt, 21)
    pdf.set_font("Helvetica", "", 9)
    pdf.set_text_color(203, 213, 225)
    pdf.cell(145, 5, _limpiar_texto_pdf(f"Colegio A-Lafken  |  Manual practico para UTP y Direccion  |  {fecha}"))
    pdf.set_y(34)

    dibujar_titulo_seccion("1.", "COMO ARMAR UN HORARIO PASO A PASO (MENU LATERAL)")
    dibujar_item("Inicio rapido (Empezar desde 0)", "En Utilidades -> 'Empezar desde 0 (Precarga)' puedes cargar en 1 clic los cursos base (Parvularia, Basica, Media, EPJA), 28 asignaturas oficiales MINEDUC, 12 docentes editables y 6 salas compartidas sin duplicar nada.")
    dibujar_item("Paso 1 - Cursos", "Crea o edita los cursos del colegio indicando nivel y jornada (Manana, Tarde, Completa o EPJA Vespertina). El sistema ajusta automaticamente la hora oficial de salida.")
    dibujar_item("Paso 2 - Asignaturas", "Administra el catalogo institucional de ramos. Puedes agregar, editar en linea o eliminar asignaturas; al renombrar una, se actualiza automaticamente en las cargas vinculadas.")
    dibujar_item("Paso 3 - Docentes", "Registra cada profesor con horas de contrato, tipo (Regular o PIE), si asiste a Consejo de Profesores y su disponibilidad visual (haz clic en los bloques donde NO puede hacer clases).")
    dibujar_item("Paso 4 - Cargas Horarias", "Asigna cuantos bloques semanales hace cada docente en cada curso. Si requiere apoyo PIE, marca Co-docencia y/o Aula de Recursos (AR). Tambien puedes subir todo desde Excel en Utilidades -> Respaldo e Importar Excel.")
    dibujar_item("Paso 5 - Electivos y Colaborativos", "Configura bandas de electivos simultaneos (3° y 4° Medio) eligiendo franja (Primera hora, Ultima hora o Libre) y si se dictan en 2 o 3 bloques seguidos por dia (ej. 13:55-16:10), mas equipos colaborativos Decreto 170.")
    dibujar_item("Paso 6 - Pre-chequeo y Generar", "Presiona 'Pre-chequeo' para detectar antes de calcular si algun curso excede su jornada o a un docente le faltan bloques disponibles. Luego elige 'Optimizacion Profunda (60s)' para lograr el mejor resultado.")

    dibujar_titulo_seccion("2.", "REGLAS AUTOMATICAS DEL MOTOR DE HORARIOS")
    dibujar_item("Basica 1° a 6° en la manana", "Lenguaje y Matematica de 1° a 6° Basico se priorizan automaticamente en los primeros bloques (08:00 a 11:20).")
    dibujar_item("Confort docente y ventanas", "Minimiza horas ventana, evita dias con solo 1 o 2 bloques aislados y respeta la jornada laboral y bloqueos de cada docente.")
    dibujar_item("Salas compartidas", "Evita que dos cursos coincidan en el Gimnasio, Laboratorio de Ciencias, Enlaces, Musica, Artes o Biblioteca CRA.")
    dibujar_item("Normativa chilena", "Incorpora Co-docencia PIE, Aula de Recursos, Trabajo Colaborativo (Decreto 170), Ley 20.903 y Consejo de Profesores (con exencion opcional).")
    dibujar_marca_agua_pdf(pdf, logo_path, page_w=210.0, page_h=297.0, ancho_mm=92.0, opacidad=0.065)

    # --- PÁGINA 2: GRILLA, VERSIONES Y COMPARTIR ---
    pdf.add_page()
    dibujar_titulo_seccion("3.", "TRUCOS Y HERRAMIENTAS EN LA GRILLA DE HORARIOS")
    dibujar_item("4 vistas rapidas", "Alterna entre 'Por Curso' (con flechas y pastillas), 'Por Docente' (con buscador), 'Por Sala' (detecta choques de espacios) y 'Sabana General'.")
    dibujar_item("Arrastrar y soltar inteligente", "Arrastra cualquier clase a otra celda: verde = espacio libre sin topes, celeste = intercambio automatico de dos bloques, rojo = tope horario impedido.")
    dibujar_item("Candado para fijar bloques", "Haz clic en el candado de una clase para fijarla en ese horario. Si luego presionas 'Regenerar', el motor respetara todos los bloques con candado y solo optimizara el resto.")
    dibujar_item("Deshacer y Rehacer (Ctrl+Z / Ctrl+Y)", "Cualquier movimiento, intercambio o cambio de candado puede revertirse al instante con los botones de la barra superior o con Ctrl+Z / Ctrl+Y.")
    dibujar_item("Buscador 'Quien esta libre?'", "En Herramientas -> 'Quien esta libre? (Reemplazo rapido)' eliges dia y bloque para ver al instante que docentes estan libres en el colegio o en hora no lectiva para cubrir una licencia.")

    dibujar_titulo_seccion("4.", "VERSIONES PORTATILES, IMPRESION Y RESPALDOS")
    dibujar_item("Historial de versiones (v1.0, v1.1, v2.0)", "En Herramientas -> 'Versiones y Perfiles' guarda cada ajuste como nueva version con estado (Borrador, En Revision, Oficial) y notas. Antes de cada regeneracion el sistema crea un auto-respaldo automatico.")
    dibujar_item("Compartir entre PCs sin sobrescribir", "Pulsa 'Exportar .json' en cualquier version para descargar un archivo liviano (.horario.json). En otro computador, usa 'Importar Version desde Otro PC': se suma como una nueva version sin borrar ni pisar las existentes.")
    dibujar_item("Comparador de versiones", "Dentro de Versiones y Perfiles -> 'Comparar 2 Versiones' puedes ver exactamente que clases se agregaron, movieron o cambiaron entre dos versiones.")
    dibujar_item("Exportar PDF y Excel", "El boton 'PDF' descarga hojas A4 horizontales listas para imprimir y pegar en sala o entregar a docentes. 'Exportar Excel' genera el libro multi-pestana oficial.")
    dibujar_item("Respaldo completo y actualizaciones", "En Utilidades -> 'Respaldo BD e Importar Excel' puedes descargar o restaurar horarios.db en 1 clic. El boton 'Actualizar' descarga mejoras desde GitHub sin tocar nunca tus datos locales.")
    dibujar_marca_agua_pdf(pdf, logo_path, page_w=210.0, page_h=297.0, ancho_mm=92.0, opacidad=0.065)

    raw = pdf.output()
    return bytes(raw) if isinstance(raw, (bytes, bytearray)) else raw.encode("latin-1")
