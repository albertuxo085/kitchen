<p align="center"><img src="docs/icon.png" width="128" alt=""></p>

<h1 align="center">Kitchen</h1>

<p align="center">
Una versión no oficial de la <a href="https://github.com/itchio/itch">aplicación de itch.io</a><br>
que encuentra todos los juegos e instala los que están alojados en otros sitios.
</p>

<p align="center"><a href="README.md">Read in English</a></p>

> **Kitchen no está hecha, respaldada ni mantenida por itch.io.** Si algo falla,
> no se lo cuentes a ellos: [abre una incidencia aquí](https://github.com/albertuxo085/kitchen/issues).
> Si no necesitas lo que añade, usa [la aplicación oficial](https://itch.io/app).

## Qué añade

- **Descargas externas.** Algunos desarrolladores alojan sus archivos en Google
  Drive, Mega, MediaFire y sitios parecidos, y la aplicación oficial no puede
  instalarlos. Kitchen los instala en tu biblioteca como cualquier otro juego.
- **Un buscador de toda la tienda.** Busca en todo itch.io y no solo en tu
  biblioteca, con filtros para Windows, juegos gratis y contenido para adultos.
  También puedes pegar el enlace de un juego.
- **Tus juegos de itch.** Si tienes la aplicación oficial, Kitchen te ofrece usar
  los juegos que ya instalaste con ella, sin copiarlos ni descargarlos otra vez.
  Las dos comparten los archivos: si desinstalas un juego en una, desaparece de
  ambas.

Todo lo demás funciona como en la aplicación oficial, y puedes tener las dos
instaladas.

## Cómo funcionan las descargas externas

Elige el archivo externo en la ventana de instalación de siempre. Después:

- **Los archivos sueltos de Mega** se descargan directamente y se comprueba que
  estén completos.
- **Los demás sitios** se abren en una ventana aparte, donde *tú* pulsas el
  botón de descarga. Kitchen recoge el archivo, lo descomprime y añade el juego a
  tu biblioteca. No se salta captchas, esperas ni límites de descarga.

| Sitio | Estado |
| --- | --- |
| Google Drive | Probado con un juego real, desde la descarga hasta abrirlo |
| Mega, MediaFire, Gofile | La página se abre en la app; falta probar una instalación completa |
| Otros | Deberían funcionar si la página ofrece una descarga normal |

Ten en cuenta que:

- Solo sirve para juegos gratuitos.
- itch.io no controla los archivos alojados en otros sitios. Instálalos solo si
  te fías del desarrollador.
- Estos juegos no se actualizan solos: instala la versión nueva cuando salga.

## Instalación

Windows 10 u 11, de 64 bits. Descarga el instalador de
[Releases](https://github.com/albertuxo085/kitchen/releases). No pide permisos de
administrador. No está firmado, así que Windows puede mostrar un aviso.

El instalador ofrece 35 idiomas y la app arranca en el que elijas; puedes cambiarlo
después en Preferencias. Lo que aún no está traducido aparece en inglés.

Kitchen no se actualiza sola. Para actualizarla, ejecuta el instalador nuevo; tus
juegos y tu sesión se conservan.

Limitaciones conocidas:

- Al iniciar sesión en el navegador, itch.io puede intentar abrir la aplicación
  oficial. Si pasa, copia en Kitchen el código que aparece en la página.
- Los accesos directos de Steam solo funcionan en modo «directo».
- El código sigue siendo compatible con Linux y macOS, pero solo se ha probado
  en Windows.

## Compilarla

Necesitas Node.js 24 y, para el instalador, Git Bash en Windows.

```bash
npm install
npm start            # versión de desarrollo
npm run ts-check     # tipos
npm test             # pruebas
node release/windows-installer/build.mjs
```

El instalador queda en `artifacts/installer`.

## Créditos y licencia

Kitchen se apoya en el trabajo del equipo de itch.io y de quienes colaboran en
[itch](https://github.com/itchio/itch) y [butler](https://github.com/itchio/butler),
la herramienta que instala y abre los juegos. Si te gusta, apoya a los
desarrolladores de los juegos a los que juegas.

[Licencia MIT](LICENSE). «itch.io» y su logo pertenecen a itch corp.
