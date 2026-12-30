# Cursado para Windows, sin conexión

Abrir **Cursado.exe**. La primera vez extrae la aplicación en
`%LOCALAPPDATA%\Cursado\versions`; el primer inicio no necesita descargas ni instalar
Node.js. Necesita Windows de 64 bits, .NET Framework 4.8 (incluido en Windows
10 actualizado y Windows 11) y Chrome o Microsoft Edge instalado.

El ejecutable inicia un servidor privado en `http://127.0.0.1:47831` y abre
la aplicación en una ventana de Chrome, o de Edge si Chrome no está instalado.
El contenido y las herramientas están incluidos: no se abre el sitio remoto.
También puede usarse ese enlace local en el navegador mientras Cursado está
abierto. El puerto se conserva entre sesiones para recordar la carpeta.

## Usar los mismos datos que la web

1. Abrir Estudio y seleccionar **la misma carpeta física** que se usa en la web.
2. Conceder lectura y escritura cuando el navegador lo solicite.
3. Trabajar normalmente. Se usan los mismos formatos y archivos, sin importación
   ni copia separada. Abrir primero Estudio también conecta la carpeta a Pizarra.

Materias, PDF, síntesis, progreso, materiales y pizarras guardados en esa carpeta
se comparten con la web. Los permisos, preferencias y las copias que existan
**solo en el almacenamiento del navegador** pertenecen a cada dirección; no se
trasladan automáticamente desde el dominio web al origen local. Guardar las
pizarras en la carpeta antes de cambiar de acceso. Los materiales que sean
únicamente enlaces necesitan descargarse para poder consultarlos sin internet.

Para alternar accesos, guardar el trabajo antes de abrir el otro. Los bloqueos
del navegador no coordinan las escrituras entre el dominio web y el origen
local: evitar editar el mismo documento a la vez en ambas ventanas.

## Funciones que necesitan conexión

Lectura y edición de archivos locales, PDF, síntesis, dibujo y las herramientas
que se ejecutan en el navegador funcionan sin internet. La IA, transcripción
y voces de proveedores externos, traducción en servidores, YouTube, enlaces,
Drive, publicación, descarga de material remoto y colaboración en vivo
necesitan conexión, igual que en la web. Al conectarse, las API de servicios
usan el servidor de la web; no se distribuyen claves privadas dentro del EXE.
El inicio de sesión de servicios externos puede necesitar abrir la web.

Las pizarras compartidas requieren una copia local para consultarse sin red.
Las imágenes y adjuntos de Estudio se conservan en
`progreso/pizarra-sync/assets` dentro de la misma carpeta. Los archivos que antes
estuvieran únicamente en el servidor deben abrirse con conexión una vez para
guardar su copia local. La web debe publicar esta misma actualización para leer
los nuevos adjuntos guardados sin conexión. No borrar esa subcarpeta.
Pizarra permite elegir **Abrir las privadas y copias de este dispositivo**
sin iniciar sesión.

## Actualizaciones con el mismo ejecutable

Conservar el **Cursado.exe de archivo único**: abre la versión más reciente
preparada en esta PC. No hace falta volver a descargarlo por cada actualización.
La versión anterior del EXE, que no tenía actualizador, se reemplaza una sola vez.

Al abrir la aplicación y cada seis horas, Cursado consulta su canal de GitHub.
Si hay una versión nueva, la descarga y comprueba en segundo plano. El trabajo
actual continúa en la versión abierta. El icono junto al reloj avisa cuando
está lista y ofrece **Aplicar actualización y reiniciar**. Guardar los cambios
y cerrar las ventanas antes de confirmar. También se aplica al elegir
**Salir de Cursado** y volver a abrir el mismo EXE. Cerrar solo la ventana del
navegador deja el servidor de la versión actual funcionando.

El menú del icono incluye **Buscar actualizaciones**. Sin internet o si falla
la descarga, se conserva la instalación disponible. Se verifica el SHA-256
del paquete y se comprueba su ejecutable antes de activar la nueva versión;
la instalación anterior permanece disponible. Si una actualización no puede
iniciarse, el lanzador recupera la versión incluida en el EXE.

Las actualizaciones cambian los archivos del programa en
`%LOCALAPPDATA%\Cursado`, mantienen `http://127.0.0.1:47831` y no reemplazan
la carpeta de estudio ni el perfil del navegador.

El flujo `.github/workflows/desktop-release.yml` compila y prueba Windows al
actualizar `main`. Solo después de pasar las pruebas publica un paquete por
versión y actualiza el manifiesto de `desktop-latest`. La descarga inicial es:
[Cursado.exe](https://github.com/Drakxard/cursado/releases/download/desktop-latest/Cursado.exe).
Este enlace y el canal empiezan a funcionar cuando se publica la primera
ejecución exitosa del flujo en GitHub; una compilación local no publica archivos.

## Cerrar y diagnóstico

Cerrar la ventana deja el servidor local disponible. Para detenerlo, guardar
y cerrar las ventanas, y elegir **Salir de Cursado** en el icono junto al reloj
de Windows. Desde ese icono también se puede reabrir Cursado o ver el registro.
Registro: `%LOCALAPPDATA%\Cursado\desktop.log`.

La alternativa `Cursado-portable.zip` contiene el mismo programa sin el
autoextractor. Extraer **todo** el ZIP y ejecutar el `Cursado.exe` de esa carpeta;
no mover el ejecutable separado de `app` y `runtime`. Esta alternativa de
diagnóstico no incluye el lanzador estable: para actualizaciones automáticas,
usar el EXE de archivo único.

## Compilar y comprobar

En el repositorio, con sus dependencias instaladas:

```powershell
npm.cmd run build:desktop
npm.cmd run test:desktop
```

El resultado está en `desktop-dist/Cursado.exe`. También se generan el ZIP,
el directorio portable, sus sumas SHA-256 y `desktop-update.json`.
El paquete completo queda en `desktop-dist/builds/<compilación>`; se conserva
la salida anterior si está en uso. `desktop-dist/latest-build.json` identifica
la nueva compilación y `desktop-dist/Cursado.exe` es una copia de acceso directo
al ejecutable generado (si esa copia estaba abierta, usar la del paquete nuevo).
No se modifica el despliegue web ni se publica en GitHub al compilar localmente.
La compilación puede necesitar internet para dependencias y fuentes;
el programa generado incluye los recursos necesarios para abrirse sin red.
