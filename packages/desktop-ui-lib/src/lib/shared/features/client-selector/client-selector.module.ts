import { CommonModule } from '@angular/common';
import { NgModule } from '@angular/core';

import { ClientSelectorComponent } from './client-selector.component';

@NgModule({
    exports: [ClientSelectorComponent],
    imports: [CommonModule, ClientSelectorComponent]
	// No providers: the stores, queries and services are `providedIn: 'root'`. Listing them here gave a lazily
	// loaded module (the task table) copies of its own, so it never saw the timer's project or task choice.
})
export class ClientSelectorModule {}
