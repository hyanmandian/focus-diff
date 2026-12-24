import { Setup } from "@/components/setup/setup";
import { boot } from "@/entries/boot";
import { mount } from "@/entries/mount";

import "@/index.css";

await boot();

mount()(<Setup />);
