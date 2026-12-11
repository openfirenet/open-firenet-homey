# Dashboard widgets

Choose a paired stove in each widget's settings. Status emphasizes room temperature and operating state. Controls adds the thermostat dial, separate requested power, mode, heating power and schedule status. Diagnostics highlights active faults and warnings alongside combustion temperature, actual heating output, runtime, service countdown, pellet total, signal and installed firmware. Missing readings appear as a dash.

The dial spans 14–28 °C in one-degree steps. Drag the handle with touch or a mouse, or use the plus and minus buttons. With the dial focused, arrow keys change the target by one degree and Home and End select the limits. During a drag the target label identifies a draft. Releasing a changed draft submits one command. Cancellation discards the draft. The widget keeps its previously observed target visible while the command is pending and refreshes the cached observation when it finishes.

The browser reads cached app observations through the widget API. It pauses periodic reads when hidden. Control availability comes from the stove profile and latest observation. Writes go through the shared bridge queue, which validates settings and checks subsequent bridge readback. A reported setting and actual combustion remain separate. Bridge reachability, stale observations and a disconnected stove have distinct indicators.

Homey owns the widget frame and width. Compose supplies a fixed initial height per widget. Layouts adapt to the available width and use Homey's semantic theme colors and dark-mode class. Each widget serves assets from its own `public` directory. The Status widget holds the canonical `shared.js` and `shared.css`; keep the Controls and Diagnostics copies byte-identical when editing them. The tests enforce that. [Widget SDK](https://apps.developer.homey.app/the-basics/widgets) · [Widget styling](https://apps.developer.homey.app/the-basics/widgets/styling)

## Local visual review

These previews come from the widget HTML, CSS and JavaScript rendered in Chrome with the Homey widget API mocked and synthetic PARO observations. They show the widget content at a 360 CSS-pixel width. Narrow and wide layouts were checked at 280 and 480 CSS pixels across all six locales. Homey dashboard rendering and touch behavior on the reference server remain to be checked.

| Widget            | Light                                                     | Dark                                                          |
| ----------------- | --------------------------------------------------------- | ------------------------------------------------------------- |
| Stove Controls    | [Heating](../widgets/stove_control/preview-light.png)     | [Ignition](../widgets/stove_control/preview-dark.png)         |
| Stove Status      | [Standby](../widgets/stove_status/preview-light.png)      | [Ignition](../widgets/stove_status/preview-dark.png)          |
| Stove Diagnostics | [Heating](../widgets/stove_diagnostics/preview-light.png) | [Active fault](../widgets/stove_diagnostics/preview-dark.png) |

Additional states cover [missing room temperature](widget-previews/control-missing-temperature-dark.png) and a [disconnected stove](widget-previews/status-disconnected-light.png).
