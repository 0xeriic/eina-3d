# Eina 3D

Maqueta 3D del Campus Río Ebro (EINA, Universidad de Zaragoza) que te dice cuál es tu próxima clase y te lleva al aula: entrada, escalera o ascensor y planta.

**Web:** https://0xeriic.github.io/eina-3d/

## Tu horario

- **Configurarlo en la web:** elige grado o máster, curso(s), asignaturas y grupos (teoría, problemas y prácticas). La configuración se guarda en tu navegador y puedes descargarla como `.ics`.
- **Subir tu `.ics`:** el que se descarga en la [Consulta pública de horarios de Unizar](https://sia.unizar.es/pds/consultaPublica/look[conpub]InicioPubHora?entradaPublica=true).

Nada de tu horario se envía a ningún servidor.

## Qué hace

- **Llévame:** dibuja en la maqueta el camino por los pasillos desde la entrada principal, planta a planta, con indicaciones, distancia y tiempo aproximado. Con «Ruta sin escaleras» va por los ascensores.
- **Aulas libres:** cruza los horarios de todos los grados y másteres para ver qué aulas no tienen clase a una hora. No incluye reservas ni otros actos.
- Se puede instalar como app y, una vez abierta, funciona sin conexión.

## Código

- `index.html`, `css/app.css`, `js/app.js`: la web, sin compilación.
- `maqueta/`: planos, salas, escaleras y pasillos en JSON.
- `sw.js`: copia para usarla sin conexión.

Para probarla hace falta un servidor (`npx http-server`); abrir `index.html` con doble clic no funciona. Al cambiar algo de `css/`, `js/` o `maqueta/`, sube el número de versión en `sw.js`, en los `?v=` de `index.html` y en `DV` de `js/app.js`.

## Datos

- `data/`: horarios públicos de todos los grados y másteres de la EINA (centro 110), ambos cuatrimestres. Los descarga cada noche `scripts/scrape_sia.py` desde la Consulta pública de horarios (acción «Actualizar horarios» en `.github/workflows/horarios.yml`). Solo se hace commit si algo ha cambiado.
- Planos y datos de espacios: visor IDEUZ (Campus FiDigital, Universidad de Zaragoza).

Proyecto no oficial: comprueba siempre el horario oficial.
