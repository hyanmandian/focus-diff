import { Settings } from "@/components/settings/settings";
import { boot } from "@/entries/boot";
import { mount } from "@/entries/mount";

import "@/index.css";
import "@/components/settings/settings.css";

document.documentElement.classList.add("settings");

await boot();

mount()(<Settings />);
