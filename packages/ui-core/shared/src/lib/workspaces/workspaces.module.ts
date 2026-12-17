import { NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';
import { NbButtonModule, NbContextMenuModule, NbIconModule, NbSpinnerModule } from '@nebular/theme';
import { TranslatePipe } from '@ngx-translate/core';
import { WorkspacesComponent } from './workspaces.component';
import { OrganizationSwitchListComponent } from './organization-switch-list.component';

@NgModule({
	imports: [
		CommonModule,
		TranslatePipe,
		NbButtonModule,
		NbContextMenuModule,
		NbIconModule,
		NbSpinnerModule
	],
	declarations: [WorkspacesComponent, OrganizationSwitchListComponent],
	exports: [WorkspacesComponent, OrganizationSwitchListComponent]
})
export class WorkspacesModule {}
