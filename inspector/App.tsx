import { mount } from "nsh";
import { Window } from "nsh/desktop";
import { Workspace } from "./src/Workspace";

mount(() => (
  <Window id="main" title="Board" defaultSize={{ width: 1440, height: 960 }}>
    {Workspace}
  </Window>
));
