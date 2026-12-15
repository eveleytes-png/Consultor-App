# AGENTS.md

## Consumo de recursos

- Está prohibido sondear servicios más seguido que cada 60 segundos. Coordiná las pestañas, suspendé el sondeo si la pestaña está oculta y espaciá las consultas cuando no haya cambios.
- Está prohibido geocodificar fuera del mapa. Reutilizá resultados ya resueltos y consultá solo las filas necesarias.
- Está prohibido recargar planillas completas de forma automática por tiempo o por eventos de foco. Cargalas al abrir la app, al pedir «Actualizar» o al detectar una revisión de la planilla distinta. Tras guardar, actualizá solo las filas o secciones afectadas.
- Todo cambio futuro debe respetar estas reglas y pasar el chequeo de consumo en el build.

## Scripts del navegador y arrays grandes

- No repitas nombres globales entre scripts clásicos ni entre declaraciones y propiedades de `window`. Usá nombres distintos o limitá el alcance al módulo o función.
- No pases arrays de tamaño variable que puedan crecer como argumentos mediante spread, por ejemplo `splice(...filas)` o `Math.max(...array)`. Usá un bucle, una reducción o una actualización por índice.
