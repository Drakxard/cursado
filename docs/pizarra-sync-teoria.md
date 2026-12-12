# Explicar un PDF con +Teoría

En la pizarra Sync de Estudio, seleccioná un único acceso PDF y presioná
**Ctrl+Enter**. Datalab extrae el documento completo por lotes en JSON y Markdown;
el JSON original conserva bloques, páginas y coordenadas. GPT-5 mini, con la
conexión Azure configurada en los servicios de Estudio, construye sus temas y
subtemas. El PDF queda como raíz de un árbol editable en el lienzo.

Se necesita una carpeta de Estudio conectada con permiso de escritura. Los
errores permiten reintentar; los lotes y esquemas de sección ya guardados se
reutilizan. Repetir Ctrl+Enter sobre un PDF preparado no duplica su árbol ni
reemplaza los títulos editados. Las respuestas excesivas o inválidas se informan
como error; no se trunca la fuente silenciosamente.

El interruptor **Off / +Teoría**, debajo del acceso, comienza apagado. Al activarlo,
la práctica comienza en la raíz. Vos explicás en voz alta; la aplicación graba
y transcribe en español argentino sin mostrar el dictado. El reconocimiento
requiere un navegador compatible, como Chrome o Edge. No se generan explicaciones
ni evaluaciones de tu voz.

- **→** guarda el nodo y comienza el siguiente, recorriendo primero todos los
  temas de un nivel antes de sus descendientes. Al terminar el último queda detenido.
- **Espacio** o el icono de pausa pausa/reanuda la misma toma.
- **✓** confirma y detiene la toma sin avanzar.
- **Reintentar** comienza una toma nueva del nodo actual. La anterior se reemplaza
  después de guardar correctamente la nueva.
- **Escuchar** muestra el reproductor nativo con la grabación pausada o terminada.
- **Esc Esc**, dentro de un segundo, o apagar el interruptor guarda el borrador
  y sale. Ocultar la pestaña pausa la captura. Cada activación vuelve a la raíz.

El árbol y las referencias a los bloques se guardan en Yjs y en su checkpoint.
Los audios y las transcripciones se guardan únicamente en la carpeta conectada,
en `progreso/pizarra-sync/teoria/<boardId>/<pdfId>/`. `source.json` conserva la
extracción original y los bloques normalizados; `source.txt` contiene su texto;
`tree.json` guarda el esquema generado; `takes.json` relaciona nodos y tomas;
`audio/` contiene grabaciones y transcripciones de voz en texto plano. Los
borradores guardan fragmentos periódicos para recuperar una toma interrumpida.
No se publican las grabaciones en la sala compartida.

## +Preguntas · La suerte del imitador

El selector ofrece **Off / +Teoría / +Preguntas**. Antes de entrar al juego,
cada nodo —incluida la raíz— debe tener una posición fijada en el PDF y una
explicación narrada confirmada con texto. Si falta algo, se indican los nodos
pendientes sin solicitar preguntas al modelo.

Las fijaciones se ordenan por su posición en el libro. Cada una señala el inicio
de un párrafo completo y su tramo termina antes del párrafo de la siguiente
fijación; la última llega al final del documento. La raíz utiliza la misma regla.
Se guarda la página y la posición dentro de ella, tomando como referencia el
inicio visible del documento al fijar. El scroll distingue temas de una misma
página; el zoom no cambia sus coordenadas normalizadas. Al pulsar la fijación se
actualiza la posición antes de capturarla, incluso tras un desplazamiento reciente.
Dos fijaciones en el mismo párrafo deben separarse. Las posiciones antiguas se
convierten usando la geometría del PDF original, conservando su hash de lectura.

GPT-5 mini recibe el fragmento completo y tu explicación para formular una sola
pregunta sutil sobre un detalle no mencionado; si no encuentra una omisión clara,
pregunta una precisión del libro. No genera evaluaciones, puntuaciones ni respuestas.
Los fragmentos demasiado extensos muestran un error para que agregues fijaciones;
no se truncan silenciosamente.

Las solicitudes se ejecutan una por una. Debajo del selector aparece el número
de preguntas pendientes sobre el total. Podés navegar la pizarra durante la espera;
las preguntas se muestran recién cuando están todas listas. Una interrupción
conserva las ya generadas y permite reanudar. Cada pregunta conserva su color claro
y se reutiliza mientras no cambien su fragmento, tu explicación o la instrucción.

La pregunta aparece centrada abajo sobre un fondo oscuro. **Espacio** o el botón
de reproducción comienza tu respuesta y después pausa/reanuda. Navegar nunca
activa el micrófono automáticamente. **✓** confirma sin avanzar; **→** guarda una
toma existente y avanza en amplitud, volviendo a la raíz después del último nodo.
También podés seleccionar directamente otro nodo del árbol. Pasar sin responder
no cuenta como una interacción completada.

La **X** de la esquina registra «no sé» y oculta esa pregunta hasta haber confirmado
una respuesta o marcado X en todos los nodos. Las preguntas ocultadas reaparecen
al completar la vuelta. Apagar el modo guarda el borrador; al reabrir se continúa
una vuelta incompleta. Después de terminarla, otra activación comienza una vuelta
nueva con las preguntas reutilizables. Las marcas X permanecen registradas aunque
después respondas. **Esc Esc** sale y ocultar la pestaña pausa la grabación.

Los archivos del juego se guardan en `preguntas/`, dentro de la carpeta de teoría
del PDF: `questions.json` conserva preguntas, colores y fragmentos; `rounds/`
conserva las vueltas y sus marcas; `vueltas/<vuelta>/<pregunta>/` guarda audios,
transcripciones y borradores de respuestas. Las explicaciones de +Teoría se
conservan separadas. Nada de este registro de respuestas se publica en la sala.

Validación:

```powershell
node --test --experimental-strip-types tests/study-theory.test.mts
node --test --experimental-strip-types tests/study-questions.test.mts
node --test tests/pdf-node-position.test.mjs
node --test tests/study-theory.browser.mjs
npm.cmd run typecheck
npm.cmd run build:study-board
node scripts/test-study-board.mjs --test-name-pattern="PDF|mixed groups|shortcut typography"
```

Las pruebas de práctica usan carpeta OPFS y simulaciones de micrófono, dictado,
Datalab y Azure; no consumen las APIs ni usan grabaciones personales.
