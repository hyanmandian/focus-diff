import { Panel } from "@/components/panel/panel";
import { boot } from "@/entries/boot";
import { mount } from "@/entries/mount";
import { start } from "@/utils/store/store";

import "@/index.css";

document.documentElement.classList.add("panel");
await boot();

mount()(<Panel />);
void start();
