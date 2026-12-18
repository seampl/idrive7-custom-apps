'use strict';
const PLAN = {
    "de.bmw.dass.driverassistanceapplications.TrafficSignDisplayControl": {
        "displaySpeedLimitAndNoPassingRestriction": "s",
        "displayForesight": "s"
    },
    "de.bmw.infotainment.fasus.FASuS": {
        "statusNextSpeedLimitRecognition": "rs",
        "statusOvertakeRecognition": "rs",
        "statusRoadSignConfigStatus": "rs",
        "statusSLITextMessage": "rs",
        "statusNPITextMessage": "rs",
        "displayForesight2": "rs",
        "statusIDriveFAS": "rs",
        "statusIDriveFASExtended": "rs"
    },
    "de.bmw.dass.settingsdriverassistancefunctions.SettingsDriverAssistanceFunctions": {
        "displayStatusSpeedLimitAssist": "s",
        "displayStatusSpeedLimitAssistForesight": "s",
        "displayStatusSpeedLimitAssistMode": "s",
        "settingSpeedLimitAssist": "s",
        "settingSpeedLimitInfoPresentation": "s"
    },
    "de.bmw.infotainment.displaydata.DisplayDataServer2": {
        "functionalLibraryData": "rs"
    },
    "de.bmw.dass.DisplayForesight": {
        "displayForesight": "s"
    },
    "de.bmw.dass.StatusDriverAssistanceFunctions": {
        "statusForesight": "s"
    },
    "de.bmw.dass.driverassistanceapplications.DisplayDriverAssistanceLateralCoordinated": {
        "displayLaneMarkings": "s"
    },
    "de.bmw.dass.GapVehicleAhead": {
        "DataFrontVehicle": "s",
        "GapVehicleDrivingAhead": "s",
        "DataFrontVehicleExtended": "s"
    },
    "de.bmw.dass.driverassistanceapplications.MultimodalControlDriverAssistance": {
        "functionAvailabilityDriverAssistance": "rs"
    },
    "de.bmw.infotainment.displaydataserver.DisplayDataServer": {
        "codingData": "r",
        "functionalLibraryData": "rs"
    }
};
const DATA = Object.keys(PLAN).reduce((out, iface) => { out[iface] = Object.keys(PLAN[iface]); return out; }, {});
module.exports = { PLAN, DATA };
