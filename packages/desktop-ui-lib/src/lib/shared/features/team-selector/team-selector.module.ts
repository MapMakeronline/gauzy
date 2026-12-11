import { CommonModule } from '@angular/common';
import { NgModule } from '@angular/core';

import { TeamSelectorComponent } from './team-selector.component';

@NgModule({
    exports: [TeamSelectorComponent],
    imports: [CommonModule, TeamSelectorComponent]
	// No providers: the stores, queries and services are `providedIn: 'root'`. Listing them here gave a lazily
	// loaded module (the task table) copies of its own, so it never saw the timer's project or task choice.
})
export class TeamSelectorModule {}
