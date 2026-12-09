/**
* 	Generic JSON rest JSL3 - extension
*	 	
*	version	: 1.1 
*	author	: dr. G.Metaxas
* 	Copyright 2020 Ambianti B.V.
* 	
*	Permission is hereby granted, free of charge, to any person obtaining a copy of this software and 
*	associated documentation files (the "Software"), to deal in the Software without restriction, 
*	including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, 
*	and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, 
*	subject to the following conditions:
*	
*	The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.
*	
*	THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, 
*	INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. 
*	IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, 
*	WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE 
*	SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
*	
*/
const memData={
	/*[name]:{
		generation:Number,
		data:Buffer|String
	}*/
};

module.exports=(name,data)=>{
	const moniker=memData[name||Symbol()]||={
		generation:0,
		data:data?Buffer.from(data):undefined,
		metadata:{}
	};
	let knownGeneration, knownData;
	return ({//storage	
		loadData:async function(ifGenerationNotMatch){
			if(ifGenerationNotMatch && (knownGeneration === moniker.generation)){
				return null;
			}else{
				knownData=moniker.data;
				knownGeneration=moniker.generation;
			};
			return knownData;
		},
			
		saveData:async function(data,ifGenerationMatch=true,metadata=undefined){
			if(ifGenerationMatch){
				//console.log({knownGen:knownGeneration,actualGen:moniker.generation});
			}
			if(ifGenerationMatch && (knownGeneration!==undefined) && (knownGeneration!==moniker.generation)){
				const error={
					code:412,
					message:`generation miss-match, storage generation:${moniker.generation} vs user generation:${knownGeneration}`
				};
				throw error;
			};
			if(metadata){
				Object.assign(moniker.metadata,metadata)
			};
			this.data=moniker.data=Buffer.from(data);	
			moniker.generation++;
			knownGeneration=moniker.generation;
		},
		
		//extra props specific to memory storage
		name,
		get data(){
			return moniker.data
		},
		set data(value){
			moniker.data=value
		}		
	});
};	