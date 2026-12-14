import { CommonModule } from '@angular/common';
import { NgModule } from '@angular/core';

import { ProjectSelectorComponent } from './project-selector.component';

@NgModule({
    exports: [ProjectSelectorComponent],
    imports: [CommonModule, ProjectSelectorComponent]
	// No providers: the stores, queries and services are `providedIn: 'root'`. Listing them here gave a lazily
	// loaded module (the task table) copies of its own, so it never saw the timer's project or task choice.
})
export class ProjectSelectorModule {}
