import { Component, Input, ChangeDetectionStrategy } from '@angular/core';
import { IOrganizationProject } from '@gauzy/contracts';
import { DEFAULT_SVG } from '@gauzy/ui-core/common';
import { TranslatePipe } from '@ngx-translate/core';

@Component({
    selector: 'ga-project-column-view',
    templateUrl: './project-column-view.component.html',
    changeDetection: ChangeDetectionStrategy.Eager,
    styleUrls: ['./project-column-view.component.scss'],
    imports: [TranslatePipe]
})
export class ProjectColumnViewComponent {
	fallbackSvg = DEFAULT_SVG;

	@Input() project: IOrganizationProject;

	constructor() {}
}
