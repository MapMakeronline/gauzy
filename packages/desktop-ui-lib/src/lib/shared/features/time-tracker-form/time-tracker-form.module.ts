import { CommonModule } from '@angular/common';
import { NgModule } from '@angular/core';
import { NbIconModule } from '@nebular/theme';
import { ClientSelectorModule } from '../client-selector/client-selector.module';
import { NoteModule } from '../note/note.module';
import { ProjectSelectorModule } from '../project-selector/project-selector.module';
import { TaskSelectorModule } from '../task-selector/task-selector.module';
import { TeamSelectorModule } from '../team-selector/team-selector.module';
import { TimeTrackerFormComponent } from './time-tracker-form.component';

@NgModule({
    exports: [TimeTrackerFormComponent],
    imports: [
        CommonModule,
        TeamSelectorModule,
        TaskSelectorModule,
        ProjectSelectorModule,
        ClientSelectorModule,
        NoteModule,
        NbIconModule,
        TimeTrackerFormComponent
    ]
	// No providers: the stores, queries and services are `providedIn: 'root'`. Listing them here gave a lazily
	// loaded module (the task table) copies of its own, so it never saw the timer's project or task choice.
})
export class TimeTrackerFormModule {}
